import { useState, type ReactNode } from "react";
import { Download, FileText } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { printDocument } from "./print-document";

/**
 * Opens a document as a PDF-ready page and lets the actor download it. The
 * document is rendered with the same components the hospital prints, so the
 * saved PDF matches the rest of the facility's documents.
 */
export function PdfViewer({
  title,
  description,
  documentId,
  label = "View PDF",
  children,
}: {
  title: string;
  description?: string;
  documentId: string;
  label?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-input px-2.5 text-xs font-medium text-foreground transition hover:bg-accent"
      >
        <FileText className="size-3.5" aria-hidden="true" />
        {label}
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[92vh] w-[calc(100vw-1.5rem)] max-w-3xl overflow-y-auto p-4 sm:p-6">
          <DialogHeader className="pr-8">
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>
              {description ??
                "Preview the document, then download it as a PDF."}
            </DialogDescription>
          </DialogHeader>
          <div className="mt-2">{children}</div>
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => printDocument(documentId)}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-3 text-sm font-semibold text-primary-foreground transition hover:bg-primary/90"
            >
              <Download className="size-4" aria-hidden="true" />
              Download PDF
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
