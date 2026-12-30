import { html, svg } from "lit";
import { lineSeats, type TableFigures } from "@waitron/shared";
import { format } from "./hours-view.js";

export function joinedTablesPicture(figures?: TableFigures) {
  const two = figures ? lineSeats([figures, figures]) : 0;
  const three = figures ? lineSeats([figures, figures, figures]) : 0;
  const end = two / 2;
  const middle = three - two;
  const caption = figures ? format("types.joined", { two: String(two), three: String(three) }) : "";
  const chairs = (count: number, x: number, y: number, dx: number, dy: number) =>
    Array.from(
      { length: count },
      (_, i) =>
        svg`<circle cx=${x + (dx * (i + 0.5)) / count} cy=${y + (dy * (i + 0.5)) / count} r=${Math.min(8, (0.4 * (dx + dy)) / count)}></circle>`,
    );
  return html`<figure>
    <svg aria-hidden="true" viewBox="0 0 300 96">
      ${
        figures &&
        [end, middle, end].map(
          (n, i) => svg`<g transform="translate(${30 + i * 80},24)">
          <rect width="80" height="48"></rect>
          <text x="40" y="30" text-anchor="middle">${n}</text>
          ${chairs(Math.ceil(middle / 2), 0, -12, 80, 0)}
          ${chairs(Math.floor(middle / 2), 0, 60, 80, 0)}
          ${i !== 1 ? chairs(end - middle, i === 0 ? -12 : 92, 0, 0, 48) : ""}
        </g>`,
        )
      }
    </svg>
    <figcaption aria-live="polite">${caption}</figcaption>
  </figure>`;
}
