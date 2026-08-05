import {
  createContext,
  useContext,
  useEffect,
  useId,
  useRef,
  type ReactNode,
} from "react";
import "./Sheet.css";

const SheetTitleIdContext = createContext<string | undefined>(undefined);

type SheetProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: ReactNode;
};

export function Sheet({ open, onOpenChange, children }: SheetProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onOpenChange(false);
    };
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onOpenChange]);

  if (!open) return null;

  return (
    <div className="sheet-root" data-state="open">
      <button
        type="button"
        className="sheet-overlay"
        aria-label="Close"
        onClick={() => onOpenChange(false)}
      />
      {children}
    </div>
  );
}

type SheetContentProps = {
  children: ReactNode;
  side?: "right" | "left";
  className?: string;
};

export function SheetContent({
  children,
  side = "right",
  className = "",
}: SheetContentProps) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    panelRef.current?.focus();
  }, []);

  return (
    <SheetTitleIdContext.Provider value={titleId}>
      <div
        ref={panelRef}
        className={`sheet-content sheet-content-${side} ${className}`.trim()}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
      >
        {children}
      </div>
    </SheetTitleIdContext.Provider>
  );
}

export function SheetHeader({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return <div className={`sheet-header ${className}`.trim()}>{children}</div>;
}

export function SheetTitle({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  const titleId = useContext(SheetTitleIdContext);
  return (
    <h2 id={titleId} className={`sheet-title ${className}`.trim()}>
      {children}
    </h2>
  );
}

export function SheetDescription({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <p className={`sheet-description ${className}`.trim()}>{children}</p>
  );
}

export function SheetClose({
  onClose,
  className = "",
}: {
  onClose: () => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      className={`sheet-close ${className}`.trim()}
      onClick={onClose}
      aria-label="Close"
    >
      ×
    </button>
  );
}

export function SheetBody({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return <div className={`sheet-body ${className}`.trim()}>{children}</div>;
}
