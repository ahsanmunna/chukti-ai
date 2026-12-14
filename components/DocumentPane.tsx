"use client";

import { useEffect, useRef, useState } from "react";
import type { DocumentMetadataDto, DocumentPageDto } from "@/lib/documents/types";
import type { Locale, Messages } from "@/lib/i18n";
import { getUploadErrorMessage } from "@/lib/ui/messages";

export type DocumentPaneStatus =
  | "idle"
  | "loading_existing"
  | "uploading"
  | "error"
  | "loaded";

export interface DocumentUploadError {
  code: string;
  message?: string;
}

export interface SelectedClauseRange {
  id: string;
  page_number: number;
  char_start: number;
  char_end: number;
}

export interface DocumentHighlightRange {
  id?: string;
  page_number: number;
  char_start: number;
  char_end: number;
}

interface DocumentPaneProps {
  messages: Messages["documentPane"];
  locale: Locale;
  status: DocumentPaneStatus;
  uploadProgress: number;
  uploadStage: "uploading" | "processing";
  uploadingFilename: string;
  error: DocumentUploadError | null;
  documentData: {
    document: DocumentMetadataDto;
    pages: DocumentPageDto[];
  } | null;
  selectedClause?: SelectedClauseRange | null;
  highlightRanges?: DocumentHighlightRange[] | null;
  onFileSelected: (file: File) => void;
  onReset: () => void;
  isLoadExistingError?: boolean;
  onRetryLoadExisting?: () => void;
  variant?: "default" | "landing";
}

export function DocumentPane({
  messages,
  locale,
  status,
  uploadProgress,
  uploadStage,
  uploadingFilename,
  error,
  documentData,
  selectedClause,
  highlightRanges,
  onFileSelected,
  onReset,
  isLoadExistingError = false,
  onRetryLoadExisting,
  variant = "default",
}: DocumentPaneProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [userPage, setUserPage] = useState<number | null>(null);
  const [prevHighlightKey, setPrevHighlightKey] = useState<string | null>(null);

  const activeRanges: DocumentHighlightRange[] =
    highlightRanges && highlightRanges.length > 0
      ? highlightRanges
      : selectedClause
        ? [selectedClause]
        : [];

  const firstRange =
    activeRanges.length > 0
      ? [...activeRanges].sort((a, b) =>
          a.page_number !== b.page_number
            ? a.page_number - b.page_number
            : a.char_start - b.char_start,
        )[0]
      : null;

  const currentHighlightKey = firstRange
    ? `${firstRange.page_number}:${firstRange.char_start}:${firstRange.char_end}`
    : null;

  if (currentHighlightKey && currentHighlightKey !== prevHighlightKey) {
    setPrevHighlightKey(currentHighlightKey);
    if (firstRange) {
      setUserPage(firstRange.page_number);
    }
  }

  const activePage = userPage ?? 1;

  useEffect(() => {
    if (firstRange) {
      const frameId = requestAnimationFrame(() => {
        const markEl = document.getElementById("highlighted-clause");
        if (markEl) {
          markEl.scrollIntoView({ behavior: "smooth", block: "center" });
        } else {
          const pageEl = document.getElementById(`contract-page-${firstRange.page_number}`);
          if (pageEl) {
            pageEl.scrollIntoView({ behavior: "smooth", block: "start" });
          }
        }
      });
      return () => cancelAnimationFrame(frameId);
    }
  }, [firstRange, currentHighlightKey]);

  const handleFiles = (files: FileList | null) => {
    if (!files || files.length === 0) {
      return;
    }
    const file = files[0];
    setUserPage(1);
    onFileSelected(file);
  };

  const jumpToPage = (pageNumber: number) => {
    setUserPage(pageNumber);
    const el = document.getElementById(`contract-page-${pageNumber}`);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  const handleDrop = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setIsDragging(false);
    handleFiles(event.dataTransfer.files);
  };

  const handleDragOver = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    if (!isDragging) {
      setIsDragging(true);
    }
  };

  const handleDragLeave = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setIsDragging(false);
  };

  if (status === "loaded" && documentData) {
    const { document: docMeta, pages } = documentData;
    const totalPages = pages.length;
    const currentPage = Math.min(Math.max(1, activePage), Math.max(1, totalPages));

    return (
      <section
        aria-label={messages.extractedTextLabel}
        className="flex flex-col h-full rounded-lg border border-border-default bg-surface-panel overflow-hidden"
      >
        <div className="shrink-0 border-b border-border-subtle bg-surface-panel p-4 sm:p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <span className="inline-flex items-center rounded border border-border-info bg-surface-info px-2 py-0.5 text-xs font-semibold text-text-info">
                {messages.extractedTextLabel}
              </span>
              <h2 className="mt-1.5 truncate text-base font-semibold text-text-primary">
                {docMeta.original_filename}
              </h2>
              <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-text-muted">
                <span>
                  {messages.pagesLabel}: {docMeta.page_count}
                </span>
                {docMeta.sha256 ? (
                  <span title={docMeta.sha256}>
                    {messages.shaLabel}: {docMeta.sha256.slice(0, 12)}
                  </span>
                ) : null}
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                setUserPage(1);
                onReset();
              }}
              className="shrink-0 rounded-md border border-border-default bg-surface-panel px-3 py-1.5 text-xs font-medium text-text-primary hover:bg-surface-subtle"
            >
              {messages.uploadAnother}
            </button>
          </div>

          {totalPages > 0 ? (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-md border border-border-subtle bg-surface-subtle px-3 py-2">
              <div className="flex items-center gap-2">
                <label
                  htmlFor="page-jump-select"
                  className="text-xs font-medium text-text-secondary"
                >
                  {messages.pageJumpLabel}
                </label>
                <select
                  id="page-jump-select"
                  value={currentPage}
                  onChange={(event) => jumpToPage(Number(event.target.value))}
                  className="rounded border border-border-default bg-surface-panel px-2 py-1 text-xs font-medium text-text-primary"
                >
                  {pages.map((page) => (
                    <option key={page.page_number} value={page.page_number}>
                      {messages.pageHeader} {page.page_number}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => jumpToPage(Math.max(1, currentPage - 1))}
                  disabled={currentPage <= 1}
                  className="rounded border border-border-default bg-surface-panel px-2.5 py-1 text-xs font-medium text-text-primary hover:bg-surface-canvas disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {messages.previousPage}
                </button>
                <button
                  type="button"
                  onClick={() => jumpToPage(Math.min(totalPages, currentPage + 1))}
                  disabled={currentPage >= totalPages}
                  className="rounded border border-border-default bg-surface-panel px-2.5 py-1 text-xs font-medium text-text-primary hover:bg-surface-canvas disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {messages.nextPage}
                </button>
              </div>
            </div>
          ) : null}
        </div>

        {/* Paper pages scrollable container */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 bg-surface-paper-well space-y-6">
          {pages.map((page) => (
            <article
              key={page.page_number}
              id={`contract-page-${page.page_number}`}
              className="paper-page rounded-sm p-6 sm:p-8 md:p-10 max-w-3xl mx-auto"
            >
              <header className="mb-4 flex items-center justify-between border-b border-border-subtle pb-2.5">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-text-muted">
                  {messages.pageHeader} {page.page_number}
                </h3>
              </header>
              <div className="font-serif-contract whitespace-pre-wrap break-words text-[15px] leading-[1.6] text-text-primary">
                {(() => {
                  if (page.text.length === 0) {
                    return messages.emptyPageText;
                  }

                  const pageRanges = activeRanges
                    .filter((r) => r.page_number === page.page_number && r.char_end > r.char_start)
                    .sort((a, b) => a.char_start - b.char_start);

                  if (pageRanges.length === 0) {
                    return page.text;
                  }

                  const text = page.text;
                  const nodes: React.ReactNode[] = [];
                  let lastIndex = 0;

                  pageRanges.forEach((range, idx) => {
                    const start = Math.max(lastIndex, Math.min(range.char_start, text.length));
                    const end = Math.max(start, Math.min(range.char_end, text.length));

                    if (start > lastIndex) {
                      nodes.push(text.slice(lastIndex, start));
                    }

                    if (end > start) {
                      const isFirstOverall =
                        firstRange?.page_number === page.page_number &&
                        firstRange.char_start === range.char_start;
                      nodes.push(
                        <mark
                          key={`mark-${page.page_number}-${start}-${idx}`}
                          id={isFirstOverall ? "highlighted-clause" : undefined}
                          className="rounded-xs bg-highlight-bg px-0.5 text-text-primary underline decoration-accent-primary decoration-2 underline-offset-4"
                        >
                          {text.slice(start, end)}
                        </mark>,
                      );
                      lastIndex = end;
                    }
                  });

                  if (lastIndex < text.length) {
                    nodes.push(text.slice(lastIndex));
                  }

                  return <>{nodes}</>;
                })()}
              </div>
            </article>
          ))}
        </div>
      </section>
    );
  }

  const isLanding = variant === "landing";

  return (
    <section
      aria-label={messages.title}
      className={
        isLanding
          ? "flex flex-col rounded-[22px] border border-border-default bg-surface-panel p-4 sm:p-7 landing-card"
          : "flex flex-col h-full rounded-lg border border-border-default bg-surface-panel p-5 sm:p-6"
      }
    >
      {!isLanding ? (
        <div className="mb-4">
          <h2 className="text-base font-semibold text-text-primary">{messages.title}</h2>
        </div>
      ) : null}

      {status === "loading_existing" ? (
        <div
          role="status"
          aria-live="polite"
          className="animate-section-in rounded-md border border-border-default bg-surface-subtle p-8 text-center my-auto space-y-3"
        >
          <p className="text-sm font-medium text-text-primary">
            {messages.loadingExistingTitle}
          </p>
          <div
            role="progressbar"
            aria-label={messages.loadingExistingTitle}
            className="progress-indeterminate-track mx-auto max-w-xs"
          >
            <div className="progress-indeterminate-bar" />
          </div>
        </div>
      ) : null}

      {status === "uploading" ? (
        <div
          role="status"
          aria-live="polite"
          className="animate-section-in rounded-md border border-border-info bg-surface-info p-6 my-auto"
        >
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm font-semibold text-text-info">{messages.uploadingTitle}</p>
            <span className="text-xs font-semibold text-text-info">
              {uploadProgress}%
            </span>
          </div>
          {uploadingFilename ? (
            <p className="mt-1 truncate text-xs text-text-secondary">{uploadingFilename}</p>
          ) : null}
          <div
            role="progressbar"
            aria-label={messages.uploadingProgressLabel}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={uploadProgress}
            className="mt-3 h-2.5 w-full overflow-hidden rounded-full border border-border-default bg-surface-panel"
          >
            <div
              className="h-full bg-accent-primary transition-[width] duration-200 ease-out"
              style={{ width: `${uploadProgress}%` }}
            />
          </div>
          {uploadStage === "processing" ? (
            <p className="mt-2 text-xs text-text-secondary">{messages.processingServer}</p>
          ) : null}
        </div>
      ) : null}

      {/* Load-failure state for saved contract (?documentId=) */}
      {status === "error" && isLoadExistingError ? (
        <div
          role="alert"
          className="animate-section-in my-auto rounded-lg border border-border-danger bg-surface-danger p-6 sm:p-8 text-center"
        >
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full border border-border-danger/30 bg-surface-panel text-text-danger mb-3">
            <svg
              aria-hidden="true"
              viewBox="0 0 20 20"
              fill="currentColor"
              className="h-6 w-6"
            >
              <path
                fillRule="evenodd"
                d="M10 18a8 8 0 1 0 0-16 8 8 0 0 0 0 16ZM8.28 7.22a.75.75 0 0 0-1.06 1.06L8.94 10l-1.72 1.72a.75.75 0 1 0 1.06 1.06L10 11.06l1.72 1.72a.75.75 0 1 0 1.06-1.06L11.06 10l1.72-1.72a.75.75 0 0 0-1.06-1.06L10 8.94 8.28 7.22Z"
                clipRule="evenodd"
              />
            </svg>
          </div>
          <h3 className="text-base font-semibold text-text-danger">
            {messages.loadExistingErrorTitle}
          </h3>
          <p className="mt-1.5 text-xs text-text-secondary max-w-sm mx-auto">
            {getUploadErrorMessage(error?.code, locale)}
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
            {onRetryLoadExisting ? (
              <button
                type="button"
                onClick={onRetryLoadExisting}
                className="rounded-md bg-accent-primary px-4 py-2 text-xs font-semibold text-text-inverse hover:bg-accent-primary-hover focus-visible:ring-2 focus-visible:ring-accent-primary focus:outline-none"
              >
                {messages.retryButton}
              </button>
            ) : null}
            <button
              type="button"
              onClick={onReset}
              className="rounded-md border border-border-default bg-surface-panel px-4 py-2 text-xs font-semibold text-text-secondary hover:bg-surface-subtle hover:text-text-primary focus-visible:ring-2 focus-visible:ring-accent-primary focus:outline-none"
            >
              {messages.startOver}
            </button>
          </div>
        </div>
      ) : null}

      {/* Standard upload error state */}
      {status === "error" && !isLoadExistingError && error ? (
        <div
          role="alert"
          className="mb-4 rounded-md border border-border-danger bg-surface-danger p-4"
        >
          <div className="flex items-start gap-2.5">
            <svg
              aria-hidden="true"
              viewBox="0 0 20 20"
              fill="currentColor"
              className="mt-0.5 h-5 w-5 shrink-0 text-text-danger"
            >
              <path
                fillRule="evenodd"
                d="M10 18a8 8 0 1 0 0-16 8 8 0 0 0 0 16ZM8.28 7.22a.75.75 0 0 0-1.06 1.06L8.94 10l-1.72 1.72a.75.75 0 1 0 1.06 1.06L10 11.06l1.72 1.72a.75.75 0 1 0 1.06-1.06L11.06 10l1.72-1.72a.75.75 0 0 0-1.06-1.06L10 8.94 8.28 7.22Z"
                clipRule="evenodd"
              />
            </svg>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center rounded border border-border-danger bg-surface-panel px-2 py-0.5 text-xs font-semibold text-text-danger">
                  {messages.errorBadge}
                </span>
              </div>
              <p className="mt-2 text-sm text-text-danger">
                {getUploadErrorMessage(error.code, locale)}
              </p>
            </div>
          </div>
        </div>
      ) : null}

      {/* Idle / normal dropzone (shown when idle or on non-load-existing error) */}
      {(status === "idle" || (status === "error" && !isLoadExistingError)) ? (
        <div
          role="region"
          aria-label={messages.dropzoneAriaLabel}
          onDrop={handleDrop}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          className={`flex flex-1 flex-col items-center justify-center border-2 border-dashed text-center transition-[background-color,border-color,box-shadow] duration-200 ease-out ${
            isLanding
              ? "rounded-[18px] px-5 py-9 sm:px-10 sm:py-12"
              : "rounded-lg p-8 sm:p-12"
          } ${
            isDragging
              ? isLanding
                ? "border-accent-primary bg-accent-soft ring-4 ring-accent-primary/15"
                : "border-accent-primary bg-accent-soft"
              : isLanding
                ? "border-border-strong/55 bg-surface-canvas/75 hover:border-accent-primary/60 hover:bg-surface-subtle/75"
                : "border-border-strong bg-surface-subtle/70 hover:bg-surface-subtle"
          }`}
        >
          <div
            className={`flex h-14 w-14 items-center justify-center bg-surface-panel shadow-xs mb-4 text-accent-primary ${
              isLanding ? "rounded-2xl border border-border-subtle" : "rounded-full"
            }`}
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={1.75}
              className="h-7 w-7"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M19.5 14.25v-2.625a3.375 3.375 0 0 0-3.375-3.375h-1.5A1.125 1.125 0 0 1 13.5 7.125v-1.5a3.375 3.375 0 0 0-3.375-3.375H8.25m6.75 12-3-3m0 0-3 3m3-3v6m-1.5-15H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 0 0-9-9Z"
              />
            </svg>
          </div>

          <h3
            className={
              isLanding
                ? "text-lg sm:text-xl font-semibold tracking-tight text-text-primary"
                : "text-base sm:text-lg font-semibold text-text-primary"
            }
          >
            {messages.emptyHeading}
          </h3>
          <p
            className={`mt-2 max-w-md text-text-secondary leading-relaxed ${
              isLanding ? "text-sm sm:text-[15px]" : "text-sm max-w-sm"
            }`}
          >
            {messages.emptyDescription}
          </p>

          <input
            ref={fileInputRef}
            type="file"
            accept="application/pdf,.pdf"
            className="sr-only"
            onChange={(event) => {
              handleFiles(event.target.files);
              event.target.value = "";
            }}
          />

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className={`mt-6 inline-flex items-center bg-accent-primary font-semibold text-text-inverse hover:bg-accent-primary-hover shadow-xs tab-transition focus-visible:ring-2 focus-visible:ring-accent-primary focus:outline-none ${
              isLanding ? "rounded-xl px-6 py-3 text-sm" : "rounded-md px-5 py-2.5 text-sm"
            }`}
          >
            {status === "error" ? messages.tryAgain : messages.chooseFileButton}
          </button>

          <div
            className={`mt-6 border-t border-border-subtle pt-4 text-center ${
              isLanding ? "max-w-lg space-y-2" : "max-w-sm space-y-1.5"
            }`}
          >
            <p className="text-xs text-text-muted">{messages.rulesNote}</p>
            <p
              className={
                isLanding
                  ? "rounded-xl border border-border-warning/40 bg-surface-warning/80 px-3.5 py-2 text-xs leading-relaxed text-text-warning"
                  : "text-xs text-text-secondary"
              }
            >
              {messages.demoNotice}
            </p>
          </div>
        </div>
      ) : null}
    </section>
  );
}
