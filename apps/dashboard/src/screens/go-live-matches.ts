export interface TaxIdMatch {
  name: string | null;
  letters: string | null;
}

export class GoLiveMatches {
  touched = false;
  #taxId?: string;
  #venues: TaxIdMatch[] = [];

  get suggested(): boolean {
    return !this.touched && this.#venues.length > 0;
  }

  taken(letters: string): TaxIdMatch | undefined {
    return this.#venues.find((venue) => venue.letters === letters);
  }

  async read(taxId: string, ask: () => Promise<TaxIdMatch[]>): Promise<void> {
    if (taxId === this.#taxId) return;
    this.#taxId = taxId;
    const pending: TaxIdMatch[] = [];
    this.#venues = pending;
    const venues = await ask().catch(() => []);
    // A changed tax ID or a refusal from the press supersedes this lookup.
    if (this.#venues === pending) this.#venues = venues;
  }

  refused(venue: TaxIdMatch): void {
    this.#venues = [venue, ...this.#venues];
  }
}
