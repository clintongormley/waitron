import { divertToPhone } from "./phone-action.js";
export function saveFile(blob: Blob, name: string, parent?: HTMLElement): void {
  const url = URL.createObjectURL(blob);
  try {
    saveFileUrl(url, name, parent);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function saveFileUrl(url: string, name: string, parent?: HTMLElement): void {
  if (divertToPhone()) return;
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  parent?.append(link);
  try {
    link.click();
  } finally {
    link.remove();
  }
}
