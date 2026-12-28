#!/bin/bash
check() { return 0; }
depends() { echo systemd; }
installkernel() { instmods xhci_pci usb_storage uas sd_mod; }
install() {
  inst_multiple cp mount umount findmnt stat blkid
  inst_hook pre-pivot 90 "$moddir/to-memory.sh"
}
