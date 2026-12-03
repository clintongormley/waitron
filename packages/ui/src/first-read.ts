export type FirstReadStage = "placeholder" | "waiting" | "unreachable";
export type FirstReadView = "quiet" | FirstReadStage;

export function watchFirstRead(show: (stage: FirstReadStage) => void): () => void {
  const shapes = setTimeout(() => show("placeholder"), 300);
  const notice = setTimeout(() => show("waiting"), 5_000);
  const recovery = setTimeout(() => show("unreachable"), 15_000);
  return () => {
    clearTimeout(shapes);
    clearTimeout(notice);
    clearTimeout(recovery);
  };
}
