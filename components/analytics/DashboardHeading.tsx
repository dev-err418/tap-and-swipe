import { DashboardTools } from "./DashboardTools";

export function DashboardHeading({tool}: {tool: "product" | "content"}) {
  return <header className="pp-heading">
    <div>
      {tool === "content"
        ? <h1 id="content-studio" className="scroll-mt-6" tabIndex={-1}>Content studio</h1>
        : <>
          <h1 id="product-pulse" className="scroll-mt-6" tabIndex={-1}>Product pulse</h1>
          <p className="pp-caption">Experiments we get ready, launch and analyze.</p>
        </>}
    </div>
    <DashboardTools current={tool}/>
  </header>;
}
