/** For an import whose file brings no switched-off receipt printer. */
export const noPrinterDelete = {
  deletePrinter: (_tx: unknown, id: string): Promise<never> =>
    Promise.reject(new Error(`the import deleted printer ${id}`)),
};
