declare module "virtual:docs-index" {
  export type DocCategory =
    | "Guide"
    | "Technical"
    | "API"
    | "Compliance"
    | "Governance";
  export type DocEntry = {
    id: string;
    path: string;
    title: string;
    category: DocCategory;
    updated: string;
    words: number;
  };
  const index: {
    docs: DocEntry[];
    commits: { commit: string; subject: string }[];
    api: { paths: number; described: number };
  };
  export default index;
}
