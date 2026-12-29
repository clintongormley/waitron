#!/bin/bash
check() { return 0; }
depends() { echo 'systemd crypt'; }
installkernel() { instmods tpm_crb tpm_tis xhci_pci usbhid hid_generic; }
install() {
  inst_binary "$systemdutildir/systemd-cryptsetup" /usr/bin/systemd-cryptsetup
  inst_multiple cryptsetup tpm2_pcrextend reboot rm setsid sh sleep systemd-ask-password openssl jq od tr fold paste head mkdir mount umount
  inst_binary /usr/bin/mawk /usr/bin/awk
  inst_simple "$moddir/unlock-master.sh" /usr/lib/waitron/unlock-master.sh
  inst_simple "$moddir/decode-master-key.awk" /usr/lib/waitron/decode-master-key.awk
  inst_libdir_file 'libtss2-*.so.*'
  inst_libdir_file 'cryptsetup/libcryptsetup-token-systemd-*.so'
  inst_hook initqueue/settled 20 "$moddir/unlock.sh"
}
