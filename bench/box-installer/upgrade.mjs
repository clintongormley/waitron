import { Buffer } from "node:buffer";

const node = "/opt/waitron-host/node/bin/node";
const cli = `${node} /opt/waitron-host/box/upgrades/cli.mjs`;
const shell = "bash /opt/waitron-host/waitron.sh";
const quote = (text) => `'${text.replaceAll("'", "'\\''")}'`;
const run = (text) => `${node} --input-type=module -e ${quote(text)}`;
export const stayedUpCheck = `import fs from "node:fs";const until=Date.now()+900000;let last="not read";function poll(){try{last=fs.readFileSync("/var/lib/docker/volumes/waitron_state/_data/recovery.json","utf8");const state=JSON.parse(last);if(state.failures===0&&state.level==="normal"){console.log("B3_STAYED_UP:"+JSON.stringify(state));return;}}catch(e){last=e.message;}if(Date.now()>=until)throw Error("startup counter did not clear: "+last);setTimeout(poll,250);}poll();`;
const stayed = run(stayedUpCheck);
// Bash 5 gives every traced command its time.
const traced = `PS4='+\${EPOCHREALTIME} '
set -euxo pipefail`;
const fingerprint = run(`
import {DatabaseSync} from 'node:sqlite'; import {createHash} from 'node:crypto';
const db=new DatabaseSync('/var/lib/docker/volumes/waitron_state/_data/venue/venue.db',{readOnly:true});
try { console.log(JSON.stringify(Object.fromEntries(['sales','sale_lines','verifactu_records','working_orders','working_order_lines'].map(table=>{
 const rows=db.prepare('select * from '+JSON.stringify(table)+' order by rowid').all();
 return [table,{count:rows.length,sha256:createHash('sha256').update(JSON.stringify(rows)).digest('hex')}];
})))); } finally {db.close()}
`);
const start = `
for attempt in $(seq 1 180); do
 if [ "$(timedatectl show -p NTPSynchronized --value)" = yes ]; then break; fi
 sleep 1
done
test "$(timedatectl show -p NTPSynchronized --value)" = yes
systemctl start waitron-app.service
/usr/local/sbin/waitron-dev-start
${stayed}
[ -f /opt/waitron/before.json ] || ${fingerprint} >/opt/waitron/before.json
jq -e '.sales.count==1 and .verifactu_records.count==1 and .working_orders.count==1' /opt/waitron/before.json
`;
const compare = `${stayed}
${fingerprint} >/opt/waitron/after.json
cmp /opt/waitron/before.json /opt/waitron/after.json
docker inspect $(docker compose --project-directory /opt/waitron -f /opt/waitron/compose.yml ps -q) | jq -e 'all(.[]; .HostConfig.RestartPolicy.Name=="unless-stopped")'
`;
const apply = `flock -n /opt/waitron.upgrade.lock ${cli} apply /opt/waitron /bin/bash /opt/waitron-host/prepare-fixture.sh`;
export const failedOnlineTrialProbe = `
app=$(docker compose --project-directory /opt/waitron -f /opt/waitron/compose.yml ps -q app)
docker inspect --format '{{.Id}} {{.State.StartedAt}}' "$app" >/opt/waitron/online-before
if A950_PROBE=trial PATH=/opt/waitron-host/probe-bin:$PATH ${apply} >/opt/waitron/online-result 2>/opt/waitron/online-error; then exit 1; fi
grep -q 'Online migration trial failed:.*injected trial refusal.*selling version and its data are unchanged' /opt/waitron/online-error || { cat /opt/waitron/online-error >&2; exit 1; }
docker inspect --format '{{.Id}} {{.State.StartedAt}}' "$app" >/opt/waitron/online-after
cmp /opt/waitron/online-before /opt/waitron/online-after
${fingerprint} >/opt/waitron/after.json
cmp /opt/waitron/before.json /opt/waitron/after.json
test ! -e /opt/waitron.upgrade-trial
test -z "$(find /opt/waitron.upgrades -mindepth 1 -maxdepth 1 -print -quit)"
`;
const dockerShim = `#!/bin/bash
if [ "$A950_PROBE" = trial ] && [ "$1" = run ]; then
 for arg in "$@"; do
  if [ "$arg" = trial ]; then echo 'injected trial refusal' >&2; exit 1; fi
 done
fi
exec /usr/bin/docker "$@"
`;
const shim = String.raw`#!/bin/bash
set -e
/bin/cp "$@"
for last in "$@"; do :; done
if [ "$A950_PROBE" != restore ] && [[ "$last" != */copies/0 ]]; then exit 0; fi
case "$*" in
 *copies/0*)
  if [ "$A950_PROBE" = block ]; then
    /opt/waitron-host/node/bin/node -e 'require("node:net").createServer().listen(443,"0.0.0.0",()=>require("node:fs").writeFileSync("/run/a950-port-ready","yes"))' >/run/a950-port.log 2>&1 </dev/null &
    echo $! >/run/a950-port.pid
    while [ ! -f /run/a950-port-ready ]; do sleep 0.1; done
  else
    if [ "$A950_PROBE" = restore ]; then touch /var/lib/docker/volumes/waitron_state/_data/partial-restore; sync; fi
    echo A950_CUT >/dev/ttyS0
    sleep infinity
  fi ;;
esac
`;
const failed = `
rm -f /run/a950-port-ready
A950_PROBE=block PATH=/opt/waitron-host/probe-bin:$PATH ${apply} >/opt/waitron/held.json
jq -e '.phase=="awaiting-choice" and .copied==true' /opt/waitron/held.json
test -z "$(docker ps -q --filter label=com.docker.compose.project=waitron)"
kill "$(cat /run/a950-port.pid)"
`;

const app =
  "$(docker compose --project-directory /opt/waitron -f /opt/waitron/compose.yml ps -q app)";
const openHours = `hour=$(date -u +%-H)
revision=$(jq .revision /opt/waitron.upgrade-settings.json 2>/dev/null || echo 0)
settings=$(printf '{"revision":%d,"automatic":true,"start":"%02d:00","end":"%02d:00"}' "$revision" $(((hour + 21) % 24)) $(((hour + 20) % 24)))
${cli} save-upgrade-settings /opt/waitron "$settings" | jq -e .ok
`;
const offeredStage = `
systemctl disable --now waitron-upgrade.timer
${run(`import {DatabaseSync} from 'node:sqlite'; const db=new DatabaseSync('/var/lib/docker/volumes/waitron_state/_data/venue/venue.db'); try { if(db.prepare("update working_orders set status='abandoned' where status='open'").run().changes!==1) throw Error('expected one open order'); } finally {db.close()}`)}
chown -R 10001:10001 "$state"
copy=$(docker create "$(jq -r .services.app.image compose.yml)")
# What a release build changes in the app: its bundles, stamped with the version, and its declaration.
docker cp - "$copy":/app </opt/waitron/a950-release.tar
rm /opt/waitron/a950-release.tar
docker commit --change 'LABEL a950=next' "$copy" a950-next
docker rm -v "$copy"
printf '%s' ${quote(`#!/bin/bash
set -euo pipefail
next=$(docker image inspect a950-next --format '{{.Id}}')
jq -c --arg app "$next" '{compose:tojson,images:(.services|map_values(.image)|.app=$app)}' /opt/waitron/compose.yml
`)} >/opt/waitron-host/prepare-next.sh
cp -rL /opt/waitron-host/release-trust /opt/waitron-host/a950-keys
ln -s a950-keys /opt/waitron-host/a950-trust
${run(`import fs from 'node:fs'; import {generateKeyPairSync} from 'node:crypto'; import {signUpgradeOffer} from '/opt/waitron-host/a950-keys/release-list.mjs';
const [current,spare]=[0,1].map(()=>generateKeyPairSync('ed25519',{publicKeyEncoding:{type:'spki',format:'pem'},privateKeyEncoding:{type:'pkcs8',format:'pem'}}));
fs.writeFileSync('/opt/waitron-host/a950-keys/current.pem',current.publicKey); fs.writeFileSync('/opt/waitron-host/a950-keys/spare.pem',spare.publicKey);
for(const [serial,version] of [[1,'0.0.2'],[2,'0.0.3']]) fs.writeFileSync('/opt/waitron-host/a950-offer-'+version+'.json',signUpgradeOffer({format:1,kind:'offer',serial,entries:[],default:version},current.privateKey));`)}
mkdir /opt/waitron-host/a950-bin
printf '%s' ${quote(`#!/bin/bash
[[ "\${@: -1}" = */upgrade-offer/waitron-offer.json ]] || exit 22
exec cat "$A950_OFFER"
`)} >/opt/waitron-host/a950-bin/curl
chmod 700 /opt/waitron-host/a950-bin/curl
${openHours}`;
const opened = `
healthy() { docker inspect $(docker compose --project-directory /opt/waitron -f /opt/waitron/compose.yml ps -q app print-agent) | jq -e 'length==2 and all(.[]; .State.Health.Status=="healthy")'; }
for attempt in $(seq 1 360); do if healthy; then break; fi; sleep 5; done
healthy
`;
const runningImages = `docker inspect $(docker compose --project-directory /opt/waitron -f /opt/waitron/compose.yml ps -q) | jq -S 'map({(.Config.Labels["com.docker.compose.service"]):.Image})|add'`;
const noAttempt = `test -z "$(find /opt/waitron.upgrades -mindepth 1 -maxdepth 1 -print -quit)"`;
/** Follows the old server's log, which goes with its container, and prints what was kept however the script ends. */
const keepMoments = `
old=${app}
docker logs --follow --timestamps "$old" >/opt/waitron/a950-old-server.log 2>&1 &
moments() (
 set +e
 [ ! -f /opt/waitron/a950-events.json ] || jq -c 'select(.Action|test("^(create|start|kill|stop|die|health_status)")) | [(.time|todate),.timeNano,.Action,.Actor.Attributes.name,.Actor.Attributes.exitCode]' /opt/waitron/a950-events.json
 grep -e '"server\\.' -e '"stream\\.' /opt/waitron/a950-old-server.log
 journalctl -b -o short-precise --no-pager -u 'waitron-box@*' | tail -n 60
 true
)
trap moments EXIT
`;
/** Counts the new release's declaration, which its first start keeps in `venue.db` before it listens. */
const declared = `declared() { ${run(`import {DatabaseSync} from 'node:sqlite'; const db=new DatabaseSync('/var/lib/docker/volumes/waitron_state/_data/venue/venue.db',{readOnly:true}); try { console.log(db.prepare("select count(*) as n from declaraciones_responsables where version='0.0.2'").get().n); } finally {db.close()}`)}; }
`;
const killOnceDeclared = `until [ "$(declared)" = 1 ]; do sleep 1; done
   echo A950_DECLARED
   kill -9 "$pid"`;
/** Runs `action` once the new server says it listens; the check containers carry no service label. */
const onceListening = (action) => `(
 set +x
 next=
 while [ -z "$next" ]; do
  sleep 0.5
  next=$(docker ps -q --no-trunc --filter label=a950=next --filter label=com.docker.compose.service=app)
 done
 pid=$(docker inspect --format '{{.State.Pid}}' "$next")
 docker logs -f "$next" 2>&1 | while read -r line; do
  case "$line" in *'"environment"'*'"event":"server.listening"'*)
   ${action} ;;
  esac
 done
 docker wait "$next"
 docker inspect "$next" >/opt/waitron/a950-stopped.json
) &
watching=$!
`;
const applyOffered = (version) =>
  `A950_OFFER=/opt/waitron-host/a950-offer-${version}.json PATH=/opt/waitron-host/a950-bin:$PATH flock -n /opt/waitron.upgrade.lock ${cli} apply-offered-upgrade /opt/waitron 0.0.1 ${version} /opt/waitron-host/a950-trust /bin/bash /opt/waitron-host/prepare-next.sh | tee /opt/waitron/a950-outcome.json`;

// A bucket inside the emulated PC: the S3 server from the app's own image, as a host service.
const bucketStage = `
copy=$(docker create a950-next)
mkdir -p /opt/a950-bucket/data/rehearsal /opt/a950-bucket/meta
docker cp "$copy":/usr/local/bin/versitygw /opt/a950-bucket/versitygw
docker rm -v "$copy"
printf '%s' ${quote(`[Unit]
Before=docker.service
[Service]
Environment=ROOT_ACCESS_KEY_ID=rehearsal ROOT_SECRET_ACCESS_KEY=SYNTHETIC-bucket-secret
ExecStart=/opt/a950-bucket/versitygw --port 127.0.0.1:7070 --region us-east-1 posix --sidecar /opt/a950-bucket/meta /opt/a950-bucket/data
Restart=always
[Install]
WantedBy=multi-user.target
`)} >/etc/systemd/system/a950-bucket.service
systemctl enable a950-bucket.service
# The new version never answers healthy, and the box waits longer, so its Litestream has time to run.
sed -i 's/compose:tojson/compose:(.services.app.healthcheck.test=["CMD","false"]|tojson)/' /opt/waitron-host/prepare-next.sh
grep -q '"CMD","false"' /opt/waitron-host/prepare-next.sh
sed -i 's/"--wait-timeout", "180"/"--wait-timeout", "600"/; s/performance.now() + 180_000/performance.now() + 600_000/' /opt/waitron-host/box/upgrades/host.mjs
test "$(grep -cF -e '"--wait-timeout", "600"' -e 'performance.now() + 600_000' /opt/waitron-host/box/upgrades/host.mjs)" = 2
`;
// Litestream moves its counter about a minute after it starts. The counter reads as missing until the
// server has also saved a note about the copy, which it puts off for the first ten minutes after a start.
const bucketReads = `
copied() { find /opt/a950-bucket/data/rehearsal -name '*.ltx' -printf '%P\\n' | cut -d/ -f1 | sort -u; }
counter() { ${run(`import {DatabaseSync} from 'node:sqlite'; const db=new DatabaseSync('/var/lib/docker/volumes/waitron_state/_data/venue/venue.db',{readOnly:true}); try { console.log(db.prepare("select seq from _litestream_seq where exists (select 1 from settings where module='backup_watch')").get().seq); } finally {db.close()}`)}; }
`;
// The server warns when it will try Litestream again; after an error it does not try again by itself.
const bucketBefore = `${bucketReads}
copy_off() { docker logs --since "$(docker inspect --format '{{.State.StartedAt}}' "$old")" "$old" 2>&1 | grep '"event":"stream\\.litestream_unavailable"' | grep '"level":"error"' >/dev/null; }
set +x
for attempt in $(seq 1 240); do
 if [ -n "$(copied)" ] && counter 2>/dev/null; then break; fi
 if copy_off; then break; fi
 sleep 5
done
set -x
if [ -z "$(copied)" ] || ! counter; then
 set +e
 echo A950_NO_COPY
 docker compose --project-directory /opt/waitron -f /opt/waitron/compose.yml logs --no-color app 2>&1 | grep -e '"stream\\.' -e litestream | tail -n 60
 systemctl is-active a950-bucket.service
 uptime
 exit 1
fi
before=$(copied)
test -n "$before"
`;
const killOnceCopied = `base=$(counter)
   until [ "$(copied)" != "$before" ] && now=$(counter) && [ "$now" != "$base" ]; do sleep 1; done
   echo "A950_COPIED: counter $base to $now, folders $(copied | tr '\\n' ' ')"
   ${killOnceDeclared}`;

export function upgradeStage({ offered = false, bucket = false } = {}) {
  const prepare = run(
    `import fs from 'node:fs'; const compose=fs.readFileSync('/opt/waitron/compose.yml','utf8'); const config=JSON.parse(compose); console.log(JSON.stringify({compose,images:Object.fromEntries(Object.entries(config.services).map(([name,s])=>[name,s.image]))}));`,
  );
  return `${traced}
mkdir /run/a950-inputs
mount /dev/vdb /run/a950-inputs
state=$(docker volume create waitron_state)
state=$(docker volume inspect --format '{{.Mountpoint}}' "$state")
tar -xf /run/a950-inputs/source-state.tar -C "$state"
chown -R 10001:10001 "$state"
cp /run/a950-inputs/fixture-env.json /opt/waitron/fixture-env.json
${offered ? "cp /run/a950-inputs/a950-release.tar /opt/waitron/a950-release.tar\n" : ""}umount /run/a950-inputs
cd /opt/waitron
COMPOSE_PROFILES=practice-inbox docker compose config --format json >/run/a950-compose.json
${run(`import fs from 'node:fs'; import {execFileSync} from 'node:child_process'; const c=JSON.parse(fs.readFileSync('/run/a950-compose.json','utf8')); Object.assign(c.services.app.environment,JSON.parse(fs.readFileSync('/opt/waitron/fixture-env.json','utf8'))); for(const s of Object.values(c.services)){s.image=execFileSync('docker',['image','inspect',s.image,'--format','{{.Id}}'],{encoding:'utf8'}).trim();} fs.writeFileSync('/opt/waitron/compose.yml',JSON.stringify(c));`)}
printf '%s\\n' ${quote(`#!/bin/bash\n${prepare}\n`)} >/opt/waitron-host/prepare-fixture.sh
mkdir /opt/waitron-host/probe-bin
printf '%s' ${quote(shim)} >/opt/waitron-host/probe-bin/cp
chmod 700 /opt/waitron-host/probe-bin/cp
printf '%s' ${quote(dockerShim)} >/opt/waitron-host/probe-bin/docker
chmod 700 /opt/waitron-host/probe-bin/docker
${offered ? offeredStage : ""}${bucket ? bucketStage : ""}timedatectl set-ntp true
sync
echo A950_STAGED
systemctl poweroff
`;
}

export function upgradePayload(mode, { bucket = false } = {}) {
  if (mode === "manual")
    return `set -euxo pipefail
${start}
${failedOnlineTrialProbe}
${apply} >/opt/waitron/success.json 2>/opt/waitron/success.log || { upgrade_exit=$?; cat /opt/waitron/success.log >&2; exit "$upgrade_exit"; }
cat /opt/waitron/success.log >&2
grep -q "Online migration trial passed" /opt/waitron/success.log
jq -e '.phase=="committed" and .target=="candidate" and ([.checks[]|select(.name=="sale" and .ok==true and .details.total=="1.00" and .details.fiscalRecords==2)]|length)==1' /opt/waitron/success.json
${compare}
${failed}
${shell} restore
systemctl start waitron-app.service
${compare}
${failed}
${shell} keep
systemctl start waitron-app.service
${compare}
echo A950_MANUAL_OK
`;
  if (mode === "reopened")
    return `set -euxo pipefail
${start}
${compare}
echo A950_REOPENED_OK
`;
  if (mode === "copy")
    return `set -euxo pipefail
${start}
A950_PROBE=copy PATH=/opt/waitron-host/probe-bin:$PATH ${apply}
`;
  if (mode === "held")
    return `set -euxo pipefail
if /usr/local/sbin/waitron-dev-start; then exit 1; fi
${cli} status /opt/waitron >/opt/waitron/status.json
jq -e '.phase=="awaiting-choice" and .copied==false' /opt/waitron/status.json
test -z "$(docker ps -q --filter label=com.docker.compose.project=waitron)"
${shell} restore
systemctl start waitron-app.service
${compare}
echo A950_HELD_OK
`;
  if (mode === "restore")
    return `set -euxo pipefail
${start}
${failed}
A950_PROBE=restore PATH=/opt/waitron-host/probe-bin:$PATH ${shell} restore
`;
  if (mode === "restored")
    return `set -euxo pipefail
${start}
${compare}
test ! -e /var/lib/docker/volumes/waitron_state/_data/partial-restore
test -z "$(find /opt/waitron.upgrades -mindepth 1 -maxdepth 1 -print -quit)"
echo A950_RESTORED_OK
`;
  if (mode === "goes-back")
    return `${traced}
${start}
${keepMoments}
${opened}
${declared}test "$(declared)" = 0
${bucket ? bucketBefore : ""}${runningImages} >/opt/waitron/a950-old-images.json
docker events --filter type=container --format '{{json .}}' >/opt/waitron/a950-events.json &
events=$!
${onceListening(bucket ? killOnceCopied : killOnceDeclared)}
${applyOffered("0.0.2")}
# "(running)" here would mean a server too slow for the box's wait, not the one killed above.
if ! jq -e '.status=="rolled-back" and .reason=="the new version did not open (stopped)"' /opt/waitron/a950-outcome.json; then
 set +e
 echo A950_NOT_TRIED
 cat /opt/waitron/a950-outcome.json
 docker compose --project-directory /opt/waitron -f /opt/waitron/compose.yml logs --no-color --timestamps app 2>&1 | grep -e '"server\\.' -e '"stream\\.' -e litestream | tail -n 80
 docker inspect --format '{{json .State}}' "$(docker compose --project-directory /opt/waitron -f /opt/waitron/compose.yml ps -a -q app)"
 uptime
 exit 1
fi
wait "$watching"
jq '.[0].State' /opt/waitron/a950-stopped.json
jq -e '.[0].State | .ExitCode==137 and all(.Health.Log[]?; .ExitCode!=0)' /opt/waitron/a950-stopped.json
${opened}
${compare}
test "$(declared)" = 0
kill "$events"
# The old server's own "healthy" shows that this log would have held the new server's.
jq -se 'map(.Actor.Attributes as $of|select($of["com.docker.compose.service"]=="app")|{next:($of.a950=="next"),Action}) | (map(select(.next and .Action=="start"))|length)==1 and (any(.[]; .next and .Action=="health_status: healthy")|not) and any(.[]; (.next|not) and .Action=="health_status: healthy")' /opt/waitron/a950-events.json
${runningImages} | cmp /opt/waitron/a950-old-images.json -
${noAttempt}
jq -e '.status=="rolled-back" and .fromVersion=="0.0.1" and .toVersion=="0.0.2"' /opt/waitron.upgrade-result.json
sync
trap - EXIT
moments
echo A950_WENT_BACK_OK
`;
  if (mode === "cut-opening")
    return `${traced}
${start}
${opened}
${onceListening(`[ "$(docker inspect --format '{{.State.Health.Status}}' "$next")" != starting ] || echo A950_CUT`)}
${applyOffered("0.0.3")}
echo 'the upgrade ended before the power was cut'
exit 1
`;
  // The version is sound and nothing was sold, so its second start opens and the box finishes on it.
  if (mode === "opened-again")
    return `${traced}
for attempt in $(seq 1 600); do
 case "$(systemctl is-active waitron-app.service || true)" in active | failed) break ;; esac
 sleep 3
done
journalctl -b -o cat --no-pager -u waitron-upgrade-recovery.service -u waitron-app.service
systemctl is-active waitron-app.service
decided() { journalctl -b -o cat --no-pager -u "$1" | jq -cR 'fromjson? // empty | objects | select(.phase=="committed")'; }
decided waitron-upgrade-recovery.service | jq -se 'length==1 and .[0].target=="candidate" and .[0].finishedAt==null'
decided waitron-app.service | jq -se 'length==1 and .[0].target=="candidate" and .[0].finishedAt!=null and .[0].notOpened==null'
${opened}
${compare}
test "$(docker inspect --format '{{index .Config.Labels "a950"}}' "${app}")" = next
${noAttempt}
jq -e '.status=="upgraded" and .fromVersion=="0.0.1" and .toVersion=="0.0.3"' /opt/waitron.upgrade-result.json
echo A950_OPENED_AGAIN_OK
`;
  throw new Error("Unknown upgrade rehearsal mode");
}

export function upgradeUnit(payload, seconds = 6000) {
  return `[Unit]\nRequires=docker.service\nAfter=docker.service NetworkManager.service\nFailureAction=poweroff-force\n[Service]\nType=oneshot\nStandardOutput=tty\nStandardError=tty\nTTYPath=/dev/ttyS0\nExecStart=/bin/bash -ec 'printf %%s ${Buffer.from(payload).toString("base64")} | base64 -d | bash -e'\nTimeoutStartSec=${seconds}\n`;
}

export { app, applyOffered, compare, openHours, opened, run, start, traced };
