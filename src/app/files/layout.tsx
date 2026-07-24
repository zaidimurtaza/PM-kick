/** Full-height layout for the Files workspace (no page scroll chrome). */
export default function FilesLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      {children}
    </div>
  );
}
