// The 130% look fixture from @waitron/ui builds its sheet with @waitron/ui-core, which imports its
// CSS as raw strings (`*.css?raw`, a Vite feature), so tsc needs the ambient declaration here too.
declare module "*.css?raw" {
  const css: string;
  export default css;
}
