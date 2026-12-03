import { qrModules } from "@waitron/shared/src/qr.js";
import { QR_QUIET_ZONE } from "@waitron/shared/src/qr-quiet-zone.js";

const CELL = 6;
/** Room for any code these tests film; a smaller code is drawn in its top-left corner. */
const SIZE = 360;

/** A camera that films `text` as a QR code, drawn onto a canvas again every 50 ms so the stream
 * keeps sending frames. In Chromium only: this is not evidence about a real camera. */
export function cameraFilming(text: string): { stream: MediaStream; stop: () => void } {
  return cameraShowing(text);
}

/** As `cameraFilming`, but `show` changes what it films; `null` films a blank picture. */
export function cameraShowing(first: string | null): {
  stream: MediaStream;
  show: (text: string | null) => void;
  stop: () => void;
} {
  let shown = first === null ? null : qrModules(first);
  const canvas = document.createElement("canvas");
  canvas.width = SIZE;
  canvas.height = SIZE;
  const context = canvas.getContext("2d")!;
  const draw = () => {
    context.fillStyle = "#fff";
    context.fillRect(0, 0, SIZE, SIZE);
    if (shown === null) return;
    context.fillStyle = "#000";
    shown.forEach((row, y) => {
      row.forEach((dark, x) => {
        if (dark)
          context.fillRect((x + QR_QUIET_ZONE) * CELL, (y + QR_QUIET_ZONE) * CELL, CELL, CELL);
      });
    });
  };
  draw();
  const redraw = setInterval(draw, 50);
  const stream = canvas.captureStream(20);
  return {
    stream,
    show: (text) => {
      shown = text === null ? null : qrModules(text);
      draw();
    },
    stop: () => clearInterval(redraw),
  };
}
