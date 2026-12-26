# The Waitron node's app image. Built from the repository root:
#   docker build -f deploy/Dockerfile -t waitron:dev .   (`pnpm build:image`)

ARG WAITRON_BUILD_ID=development
ARG WAITRON_IMAGE_CREATED
ARG WAITRON_IMAGE_REF

# ---------------------------------------------------------------------------
# Build stage — install the workspace and run the builds that already exist.
# ---------------------------------------------------------------------------
FROM node:26.15.1 AS build

# pnpm is installed by npm rather than corepack: corepack is no longer shipped in the node image
# (measured on node:26 — `corepack: not found`). The version is the root package.json's
# `packageManager` field; the two must stay equal or the lockfile check below is meaningless.
RUN set -eux; \
  bounded() { for attempt in 1 2 3; do timeout -k 10 60 "$@" && return 0; echo "attempt $attempt of 3 failed or stalled: $*" >&2; done; return 1; }; \
  bounded npm install --global pnpm@9.15.0

# The root `prepare` script installs git hooks, which a build context without .git cannot do and an
# image has no use for.
ENV HUSKY=0

WORKDIR /src
COPY . .
ARG WAITRON_BUILD_ID
ARG WAITRON_SOURCE_METADATA
RUN --network=none mkdir -p build \
  && if [ "$WAITRON_BUILD_ID" = development ]; then \
    printf '%s\n' null > build/hour-release.json; \
  else \
    source_metadata="$WAITRON_SOURCE_METADATA"; \
    if [ -z "$source_metadata" ]; then source_metadata="$(cat build/source-metadata)" || exit 1; fi; \
    node scripts/generate-hour-release.mjs --source "$WAITRON_BUILD_ID" --source-metadata "$source_metadata" > build/hour-release.json; \
  fi
RUN set -eux; \
  bounded() { for attempt in 1 2 3; do timeout -k 10 300 "$@" && return 0; echo "attempt $attempt of 3 failed or stalled: $*" >&2; done; return 1; }; \
  bounded pnpm install --frozen-lockfile

# Empty or unset, the bundles are stamped as no release (scripts/bundle-node.mjs).
ARG WAITRON_RELEASE_VERSION
# `@waitron/server`'s build emits dist/server.js, dist/node-entry.js (this image's ENTRYPOINT), the
# four operator CLIs, dist/drizzle/ and dist/node_modules/@waitron/ui-core/ (copy-migrations.mjs);
# The web apps emit dist/ via Vite.
RUN pnpm --filter @waitron/server build \
  && pnpm --filter @waitron/till build \
  && pnpm --filter @waitron/dashboard build \
  && pnpm --filter @waitron/setup build \
  && pnpm --filter @waitron/customer-menu build \
  && pnpm --filter @waitron/print-agent-app build

# sharp stays out of every server bundle (`--external:sharp`): its native addon and the libvips
# library the addon loads cannot be bundled. This gathers sharp and what it loads at run time into
# one plain directory, following pnpm's links, for the runtime stage to put beside the bundle. pnpm
# also installs the musl builds; the slim image is glibc, so they are dropped. The last line fails the
# build when no linux glibc build of the addon or of libvips was gathered, for any architecture;
# image-smoke's sharp step is what loads sharp in the built image.
RUN set -eux; \
  [ "$(ls -d /src/node_modules/.pnpm/sharp@* | wc -l)" -eq 1 ]; \
  mkdir -p /sharp-runtime/node_modules; \
  cp -rL /src/node_modules/.pnpm/sharp@*/node_modules/. /sharp-runtime/node_modules/; \
  rm -rf /sharp-runtime/node_modules/@img/*linuxmusl*; \
  ls /sharp-runtime/node_modules/@img/sharp-linux-*/lib/*.node \
    /sharp-runtime/node_modules/@img/sharp-libvips-linux-*/lib/libvips-cpp.so.*

# libvips (LGPL-3.0-or-later) is loaded by sharp as its own shared library from
# @img/sharp-libvips-linux-<arch>. That package's README is the notices list for every library
# built into the file, and versions.json names each version; both ship in /app/third-party with
# the licence texts and the written source offer (deploy/third-party/README.md).
RUN set -eux; \
  set -- /sharp-runtime/node_modules/@img/sharp-libvips-linux-*; \
  [ "$#" -eq 1 ]; \
  [ -d "$1" ]; \
  mkdir -p /third-party/libvips; \
  cp "$1/README.md" /third-party/libvips/NOTICES.md; \
  cp "$1/versions.json" /third-party/libvips/versions.json

# ---------------------------------------------------------------------------
# Declaration stage — a release's declaration folder, which the runtime stage copies to
# /app/declaration/. A build with no release version leaves /release-root/ empty, so the image has no
# folder at all. A render that refuses fails the build.
# ---------------------------------------------------------------------------
FROM build AS declaration
ARG WAITRON_RELEASE_VERSION
ARG WAITRON_PRODUCER_NAME
ARG WAITRON_PRODUCER_TAX_ID
ARG WAITRON_PRODUCER_ADDRESS
RUN set -eu; \
  mkdir /release-root; \
  if [ -n "${WAITRON_RELEASE_VERSION:-}" ]; then \
    pnpm --filter @waitron/fiscal-verifactu declaration render --version "$WAITRON_RELEASE_VERSION" --out /release-root/declaration; \
  fi

# ---------------------------------------------------------------------------
# Print-agent stage — the box-local bridge to USB/network/Bluetooth printers.
# A SEPARATE image from the app (its own compose service), built with
# `--target print-agent`. bluez supplies bluetoothctl, which the Bluetooth
# pair path spawns (deploy/apparmor/waitron-print-agent allows pairing with a
# PIN; receipts in its header); node:24-alpine never carried it. Node has no
# Bluetooth sockets, so a Bluetooth print job goes through rfcomm-send.py, run
# by python3-minimal, whose socket module has them.
# Runs as the unprivileged `node` user the base image already ships (uid 1000).
# ---------------------------------------------------------------------------
FROM node:26.15.1-slim AS print-agent
# python3-minimal goes in alone and first, so the packages it adds to the base image can be listed:
# their Debian copyright files ship in /app/third-party/python3-minimal (deploy/third-party/README.md).
# apt's own read timeout did not end a wait on a mirror sending a byte every 5 s, so each apt-get runs
# under an outer limit, and one that stalls or exits non-zero is retried; `APT::Update::Error-Mode "any"`
# makes an update that cannot fetch exit non-zero
# (docs/developers/ci-and-gates.md, "Every apt wait is bounded"). 300 s, not CI's 60-90 s, because
# `waitron.sh install <ref>` builds this same file on the box, for a branch or commit, over whatever
# link the box has. The apt setting is removed again so the image ships none.
RUN set -eux; \
  printf '%s\n' 'Acquire::Retries "3";' 'Acquire::http::Timeout "30";' 'Acquire::https::Timeout "30";' 'APT::Update::Error-Mode "any";' \
    > /etc/apt/apt.conf.d/99bounded-waits; \
  bounded() { for attempt in 1 2 3; do timeout 300 "$@" && return 0; echo "attempt $attempt of 3 failed or stalled: $*" >&2; done; return 1; }; \
  bounded apt-get update; \
  dpkg-query -W -f '${Package}\n' | sort > /tmp/base-packages; \
  [ -s /tmp/base-packages ]; \
  bounded apt-get install -y --no-install-recommends python3-minimal; \
  dpkg-query -W -f '${Package}\n' | sort | comm -13 /tmp/base-packages - > /tmp/python3-packages; \
  grep -qx python3-minimal /tmp/python3-packages; \
  while read -r pkg; do \
    install -d "/app/third-party/python3-minimal/$pkg"; \
    cp -L "/usr/share/doc/$pkg/copyright" "/app/third-party/python3-minimal/$pkg/copyright"; \
  done < /tmp/python3-packages; \
  dpkg-query -W -f '${Package} ${Version}\n' $(cat /tmp/python3-packages) \
    > /app/third-party/python3-minimal/PACKAGES.txt; \
  bounded apt-get install -y --no-install-recommends bluez; \
  rm -rf /var/lib/apt/lists/* /tmp/base-packages /tmp/python3-packages /etc/apt/apt.conf.d/99bounded-waits
# The state volume's mount path, pre-created and chowned so a fresh named volume comes up writable by
# the non-root process (same rule as the app image's /var/lib/waitron paths).
RUN install -d -o node -g node /var/lib/waitron-print-agent
COPY --from=build --chown=node:node /src/apps/print-agent/dist/print-agent.js /app/print-agent.js
COPY --from=build --chown=node:node /src/apps/print-agent/dist/print-agent.js.NOTICES.txt /app/third-party/npm/print-agent/print-agent.js.NOTICES.txt
COPY --from=build --chown=node:node /src/apps/print-agent/dist/rfcomm-send.py /app/rfcomm-send.py
ENV NODE_ENV=production \
  WAITRON_STATE_DIR=/var/lib/waitron-print-agent \
  WAITRON_SETUP_PORT=9110
# Documentation only under network_mode: host (the port is not published via Docker) — kept from the
# standalone image so the setup port is visible in `docker inspect`.
EXPOSE 9110
USER node
WORKDIR /app
CMD ["node", "/app/print-agent.js"]

ARG WAITRON_BUILD_ID
ARG WAITRON_IMAGE_CREATED
ARG WAITRON_IMAGE_REF
LABEL org.opencontainers.image.revision="${WAITRON_BUILD_ID}" \
      org.opencontainers.image.created="${WAITRON_IMAGE_CREATED}" \
      org.opencontainers.image.ref.name="${WAITRON_IMAGE_REF}"

# ---------------------------------------------------------------------------
# Litestream stage — the pinned binary the server runs as a child process to
# stream venue.db to the owner's bucket (packages/stream). A stage of its own so
# its layer depends on nothing but this RUN and survives every source change
# the build stage's `COPY . .` sees. The sums are the release's own
# checksums.txt for the tag; scripts/litestream-pin.test.ts holds them and the
# version equal to scripts/setup-litestream.mjs and packages/stream. BuildKit
# sets TARGETARCH; the classic builder leaves it empty, which `*)` refuses.
# A new version also needs its notice file regenerated (deploy/third-party/README.md).
# ---------------------------------------------------------------------------
FROM node:26.15.1 AS litestream
ARG TARGETARCH
RUN set -eux; \
  version=0.5.18; \
  case "${TARGETARCH}" in \
    amd64) asset="litestream-${version}-linux-x86_64.tar.gz"; sum="d3687b9fd0f2e9426bbd3da828429ff3f1dfc5c9b74d54fdf028e4ee510e7dea" ;; \
    arm64) asset="litestream-${version}-linux-arm64.tar.gz"; sum="922a09e6a7ac67f2095571894dc6382e94e1dd4cdd9674883ddf1a8e74ab982d" ;; \
    *) echo "no pinned litestream ${version} for '${TARGETARCH}'" >&2; exit 1 ;; \
  esac; \
  curl -fsSL --retry 2 --connect-timeout 15 --max-time 60 -o /tmp/litestream.tar.gz \
    "https://github.com/benbjohnson/litestream/releases/download/v${version}/${asset}"; \
  echo "${sum}  /tmp/litestream.tar.gz" | sha256sum -c -; \
  tar --no-same-owner -xzf /tmp/litestream.tar.gz -C /usr/local/bin litestream; \
  rm /tmp/litestream.tar.gz; \
  test "$(/usr/local/bin/litestream version)" = "${version}"

# ---------------------------------------------------------------------------
# versitygw stage — the pinned S3 server a spare box runs as the store the main
# box streams to. Shaped like the Litestream stage, for the same reasons. The
# sums are the ones scripts/setup-s3-test-server.mjs checks;
# scripts/versitygw-pin.test.ts holds them and the version equal to it,
# apps/server/src/testing/s3-test-server.ts and apps/server/src/spare-store.ts.
# A new version also needs both notice files regenerated (deploy/third-party/README.md).
# ---------------------------------------------------------------------------
FROM node:26.15.1 AS versitygw
ARG TARGETARCH
RUN set -eux; \
  version=1.8.0; \
  case "${TARGETARCH}" in \
    amd64) name="versitygw_v${version}_Linux_x86_64"; sum="2ba2c734d10d2c4e651d03182cb4b246656bc735a2f282db7b0b73fba6073467" ;; \
    arm64) name="versitygw_v${version}_Linux_arm64"; sum="b34051d33f5a9c457f790896acb7bd7d7e15ad8d92efb70616b924f37e401910" ;; \
    *) echo "no pinned versitygw ${version} for '${TARGETARCH}'" >&2; exit 1 ;; \
  esac; \
  curl -fsSL --retry 2 --connect-timeout 15 --max-time 120 -o /tmp/versitygw.tar.gz \
    "https://github.com/versity/versitygw/releases/download/v${version}/${name}.tar.gz"; \
  echo "${sum}  /tmp/versitygw.tar.gz" | sha256sum -c -; \
  tar --no-same-owner -xzf /tmp/versitygw.tar.gz -C /usr/local/bin --strip-components=1 "${name}/versitygw"; \
  rm /tmp/versitygw.tar.gz; \
  test "$(/usr/local/bin/versitygw --version | sed -nE 's/^Version *: ([0-9.]+)$/\1/p')" = "${version}"

# ---------------------------------------------------------------------------
# Runtime stage — the build outputs and a non-root user.
# ---------------------------------------------------------------------------
FROM node:26.15.1-slim AS runtime

# libcap2-bin is here for the setcap below. apt-get is bounded as in the print-agent stage.
RUN set -eux; \
  printf '%s\n' 'Acquire::Retries "3";' 'Acquire::http::Timeout "30";' 'Acquire::https::Timeout "30";' 'APT::Update::Error-Mode "any";' \
    > /etc/apt/apt.conf.d/99bounded-waits; \
  bounded() { for attempt in 1 2 3; do timeout 300 "$@" && return 0; echo "attempt $attempt of 3 failed or stalled: $*" >&2; done; return 1; }; \
  bounded apt-get update; \
  bounded apt-get install -y --no-install-recommends ca-certificates libcap2-bin; \
  rm -rf /var/lib/apt/lists/* /etc/apt/apt.conf.d/99bounded-waits

# The on-prem profile is `network_mode: host`, whose namespace keeps the kernel's
# ip_unprivileged_port_start=1024, so a non-root bind to 443 fails EACCES there — while Docker's own
# bridge namespace sets 0 and needs nothing. The capability makes both profiles work, and Docker's
# default capability set retains CAP_NET_BIND_SERVICE, so nothing is added at run time.
RUN setcap cap_net_bind_service=+ep /usr/local/bin/node

# The pinned Litestream (the `litestream` stage), on PATH, where the server's default
# WAITRON_LITESTREAM_BIN (`litestream`) finds it.
COPY --from=litestream /usr/local/bin/litestream /usr/local/bin/litestream

# The pinned versitygw (the `versitygw` stage); only a spare box runs it.
COPY --from=versitygw /usr/local/bin/versitygw /usr/local/bin/versitygw

RUN groupadd --system --gid 10001 waitron \
  && useradd --system --uid 10001 --gid 10001 --home-dir /var/lib/waitron \
    --shell /usr/sbin/nologin waitron

# A fresh named volume INHERITS the ownership of the image path it is mounted over: a pre-created,
# chowned path comes up owned by the app and writable, while a path the image never created comes up
# root:root and the non-root process cannot write to it at all. Adding a volume to compose.yml
# without its line here is therefore a boot failure, not a warning.
RUN install -d -o waitron -g waitron -m 0700 /var/lib/waitron \
  && install -d -o waitron -g waitron -m 0700 \
    /var/lib/waitron/state \
    /var/lib/waitron/logs \
    /var/lib/waitron/backups \
  && install -d -o waitron -g root -m 0770 /var/lib/waitron/tunnel

# Copy only the runtime entries and declared operator commands. The bundle's package.json
# declares /app's module system independently of the parent filesystem.
COPY --from=build --chown=waitron:waitron /src/apps/server/dist/assets/ /app/assets/
COPY --from=build --chown=waitron:waitron /src/apps/server/dist/guide/ /app/guide/
COPY --from=build --chown=waitron:waitron \
  /src/apps/server/dist/server.js \
  /src/apps/server/dist/node-entry.js \
  /src/apps/server/dist/backup-verification.js \
  /src/apps/server/dist/fiscal-certificate-diagnosis.js \
  /src/apps/server/dist/certificate-open.js \
  /src/apps/server/dist/upgrade-checks.js \
  /src/apps/server/dist/bin-restore.js \
  /src/apps/server/dist/bin-rejoin.js \
  /src/apps/server/dist/bin-cloud-certificate.js \
  /src/apps/server/dist/bin-break-glass.js \
  /src/apps/server/dist/package.json \
  /app/
COPY --from=build --chown=waitron:waitron /src/apps/server/dist/drizzle/ /app/drizzle/
COPY --from=build --chown=waitron:waitron /src/apps/till/dist/ /app/web/till/
COPY --from=build --chown=waitron:waitron /src/apps/dashboard/dist/ /app/web/dashboard/
COPY --from=build --chown=waitron:waitron /src/apps/setup/dist/ /app/web/setup/
COPY --from=build --chown=waitron:waitron /src/apps/customer-menu/dist/ /app/web/customer-menu/
COPY --from=build --chown=waitron:waitron /src/packages/country-es/demo-media/ /app/demo-media/
COPY --from=build --chown=waitron:waitron /sharp-runtime/node_modules/ /app/node_modules/
COPY --from=build --chown=waitron:waitron /src/apps/server/dist/node_modules/@waitron/ /app/node_modules/@waitron/
COPY --from=build --chown=waitron:waitron /src/deploy/third-party/ /app/third-party/
COPY --from=build --chown=waitron:waitron \
  /src/apps/server/dist/server.js.NOTICES.txt \
  /src/apps/server/dist/node-entry.js.NOTICES.txt \
  /src/apps/server/dist/backup-verification.js.NOTICES.txt \
  /src/apps/server/dist/fiscal-certificate-diagnosis.js.NOTICES.txt \
  /src/apps/server/dist/certificate-open.js.NOTICES.txt \
  /src/apps/server/dist/upgrade-checks.js.NOTICES.txt \
  /src/apps/server/dist/bin-restore.js.NOTICES.txt \
  /src/apps/server/dist/bin-rejoin.js.NOTICES.txt \
  /src/apps/server/dist/bin-cloud-certificate.js.NOTICES.txt \
  /src/apps/server/dist/bin-break-glass.js.NOTICES.txt \
  /app/third-party/npm/server/
COPY --from=build --chown=waitron:waitron /src/apps/till/dist/THIRD-PARTY-NOTICES.txt /app/third-party/npm/till/THIRD-PARTY-NOTICES.txt
COPY --from=build --chown=waitron:waitron /src/apps/dashboard/dist/THIRD-PARTY-NOTICES.txt /app/third-party/npm/dashboard/THIRD-PARTY-NOTICES.txt
COPY --from=build --chown=waitron:waitron /src/apps/setup/dist/THIRD-PARTY-NOTICES.txt /app/third-party/npm/setup/THIRD-PARTY-NOTICES.txt
COPY --from=build --chown=waitron:waitron /src/apps/customer-menu/dist/THIRD-PARTY-NOTICES.txt /app/third-party/npm/customer-menu/THIRD-PARTY-NOTICES.txt
COPY --from=build --chown=waitron:waitron /third-party/libvips/ /app/third-party/libvips/
# Copying the root rather than the folder lets a build that is not a release copy nothing.
COPY --from=declaration --chown=waitron:waitron /release-root/ /app/

# Set in the image: the server's own defaults for these sit beside the bundle,
# which is a read-only layer. Every writable path is a volume.
#
# WAITRON_HTTP_HOST must be 0.0.0.0: config.ts defaults it to 127.0.0.1, which is right for a dev
# machine and wrong for every container — the phone is the screen, so a server bound to the
# container's own loopback is reachable by nothing. Measured on the first stack-up: with the
# default, the published port accepts the TCP connection (docker-proxy) and then resets the TLS
# handshake, while the in-container healthcheck passes — the two look nothing alike from outside.
#
# The two WAITRON_MANAGEMENT_* values are what a LIVE box needs to boot at all: the wizard's "live"
# writes WAITRON_ENV=production into trading.env, and config.ts then REQUIRES both (they only have
# dev defaults). Nothing else on a box sets them, so without these lines a restaurant that picks
# live gets server.config_missing on every boot until the entrypoint's counter reaches three and the
# box serves the recovery page instead — it never trades again without an operator.
#
# WAITRON_VENUE_DOMAIN is the domain a till's device cookie names, so the cookie reaches each of the
# venue's servers at its own name after a switch.
#
# These three (the two WAITRON_MANAGEMENT_* values and WAITRON_VENUE_DOMAIN) are the ON-PREM
# default, not a fixed fact: they are right only for a box reached at waitron.local, so compose.yml
# passes each from the box's .env with these as the fallback (the image's ENV beats trading.env,
# box-env.ts, so .env is the only override an operator has). They are
# copies of box-name.ts's BOX_HOSTNAME, pinned to it — along with compose's defaults and waitron.sh's
# QR URL — by scripts/deploy-image-env.test.ts, which is what makes a change to one copy fail rather
# than ship a box whose certificate, QR, relying party and device-cookie domain disagree.
ARG WAITRON_BUILD_ID
# The software producer's settings, which the release records carry. CI passes them from repository
# secrets; a build given none gets them set and empty, which the server reads as unset. compose.yml
# names none of them, so a box's .env cannot change them (scripts/deploy-image-env.test.ts).
ARG WAITRON_PRODUCER_NAME
ARG WAITRON_PRODUCER_TAX_ID
ARG WAITRON_PRODUCER_ADDRESS

ENV WAITRON_STATE_DIR=/var/lib/waitron/state \
  WAITRON_BUILD_ID=${WAITRON_BUILD_ID} \
  WAITRON_PRODUCER_NAME=${WAITRON_PRODUCER_NAME} \
  WAITRON_PRODUCER_TAX_ID=${WAITRON_PRODUCER_TAX_ID} \
  WAITRON_PRODUCER_ADDRESS=${WAITRON_PRODUCER_ADDRESS} \
  WAITRON_LOG_DIR=/var/lib/waitron/logs \
  WAITRON_DEMO_MEDIA_SOURCE=/app/demo-media \
  WAITRON_MIGRATIONS_DIR=/app/drizzle \
  WAITRON_TILL_APP_DIR=/app/web/till \
  WAITRON_CUSTOMER_MENU_APP_DIR=/app/web/customer-menu \
  WAITRON_DASHBOARD_APP_DIR=/app/web/dashboard \
  WAITRON_SETUP_APP_DIR=/app/web/setup \
  WAITRON_HTTP_PORT=443 \
  WAITRON_HTTP_HOST=0.0.0.0 \
  WAITRON_MANAGEMENT_RP_ID=waitron.local \
  WAITRON_MANAGEMENT_ORIGIN=https://waitron.local \
  WAITRON_VENUE_DOMAIN=waitron.local \
  NODE_ENV=production

USER waitron
WORKDIR /app

# No CMD: the entrypoint takes no arguments, and the four operator CLIs are run by naming their file
# with --entrypoint (deploy/README.md). A bare `docker run <image> <command>` passes the command to
# node-entry.js as arguments, which it refuses with server.entry_arguments_refused.
ENTRYPOINT ["node", "/app/node-entry.js"]

ARG WAITRON_IMAGE_CREATED
ARG WAITRON_IMAGE_REF
LABEL org.opencontainers.image.revision="${WAITRON_BUILD_ID}" \
      org.opencontainers.image.created="${WAITRON_IMAGE_CREATED}" \
      org.opencontainers.image.ref.name="${WAITRON_IMAGE_REF}"
