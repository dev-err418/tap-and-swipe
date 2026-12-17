import { DashboardTools } from "./DashboardTools";

export function DashboardHeading({tool}: {tool: "product" | "content" | "meta-ads"}) {
  return <header className="pp-heading">
    <div>
      {tool !== "product"
        ? <h1 id={tool === "content" ? "content-studio" : "meta-ads"} className="scroll-mt-6" tabIndex={-1}>
          {tool === "content" ? "Content studio" : "Meta ads"}
        </h1>
        : <>
          <h1 id="product-pulse" className="scroll-mt-6" tabIndex={-1}>Product pulse</h1>
          <p className="pp-caption">Experiments we get ready, launch and analyze.</p>
        </>}
    </div>
    <DashboardTools current={tool}/>
  </header>;
}
