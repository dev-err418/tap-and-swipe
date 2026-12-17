import "./theme.css";

export default function AnalyticsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <div className="analytics-canvas min-h-dvh text-foreground antialiased">{children}</div>;
}
