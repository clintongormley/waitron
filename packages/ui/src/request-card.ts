import { css, html, nothing, type TemplateResult } from "lit";
import "./components/wt-card.js";
export const pairingRequestStyles = css`
  .pairing-requests {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: var(--wt-space-3);
  }
  .pairing-request {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--wt-space-2);
  }
  .pairing-request-details {
    flex: 1 1 var(--wt-pairing-request-details-basis);
    min-inline-size: 0;
    overflow-wrap: anywhere;
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
  }
  .pairing-request-name {
    display: block;
    color: var(--wt-color-text);
    font-size: var(--wt-font-size-md);
    font-weight: var(--wt-font-weight-bold);
  }
  .pairing-request-actions {
    min-inline-size: 0;
    margin-inline-start: auto;
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    align-items: center;
    gap: var(--wt-space-2);
    overflow-wrap: anywhere;
  }
`;

export function requestCard({
  rowTestId,
  name,
  nameTestId,
  details,
  actions,
}: {
  rowTestId?: string;
  name: string;
  nameTestId: string;
  details: TemplateResult;
  actions: TemplateResult;
}): TemplateResult {
  return html`<li data-test=${rowTestId ?? nothing}>
    <wt-card>
      <div class="pairing-request">
        <div class="pairing-request-details">
          <span class="pairing-request-name" data-test=${nameTestId}>${name}</span>
          ${details}
        </div>
        <div class="pairing-request-actions">${actions}</div>
      </div>
    </wt-card>
  </li>`;
}
