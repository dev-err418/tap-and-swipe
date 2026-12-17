import { DashboardTools } from "./DashboardTools";

const headings = {
  product: { id: "product-pulse", title: "Product pulse", caption: "Experiments we get ready, launch and analyze." },
  content: { id: "content-studio", title: "Content studio", caption: null },
  "meta-ads": { id: "meta-ads", title: "Meta ads", caption: "Ad spend, blended returns, and paid retention." },
};

export function DashboardHeading({tool}: {tool: keyof typeof headings}) {
  const { id, title, caption } = headings[tool];
  return <header className="pp-heading">
    <div>
      <h1 id={id} className="scroll-mt-6" tabIndex={-1}>{title}</h1>
      {caption && <p className="pp-caption">{caption}</p>}
    </div>
    <DashboardTools current={tool}/>
  </header>;
}
