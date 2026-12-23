export function PageHeader({ title }: { title: string }) {
  return (
    <header className="page-header">
      <h1 className="page-title">{title}</h1>
    </header>
  );
}
