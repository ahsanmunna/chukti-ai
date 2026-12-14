"use client";

import type { DocumentMetadataDto, DocumentPageDto } from "@/lib/documents/types";
import type { Locale, Messages } from "@/lib/i18n";
import {
  DocumentPane,
  type DocumentHighlightRange,
  type DocumentPaneStatus,
  type DocumentUploadError,
  type SelectedClauseRange,
} from "./DocumentPane";

export const SAMPLE_DOCUMENT_ID = "409cf655-e62a-458f-82ee-15c98e77aa84";

interface EmptyLandingProps {
  messages: Messages;
  locale: Locale;
  docStatus: DocumentPaneStatus;
  uploadProgress: number;
  uploadStage: "uploading" | "processing";
  uploadingFilename: string;
  docError: DocumentUploadError | null;
  documentData: {
    document: DocumentMetadataDto;
    pages: DocumentPageDto[];
  } | null;
  selectedClause: SelectedClauseRange | null;
  highlightRanges: DocumentHighlightRange[] | null;
  onFileSelected: (file: File) => void;
  onReset: () => void;
  isLoadExistingError: boolean;
  onRetryLoadExisting: () => void;
  onOpenSample: () => void;
}

export function EmptyLanding({
  messages,
  locale,
  docStatus,
  uploadProgress,
  uploadStage,
  uploadingFilename,
  docError,
  documentData,
  selectedClause,
  highlightRanges,
  onFileSelected,
  onReset,
  isLoadExistingError,
  onRetryLoadExisting,
  onOpenSample,
}: EmptyLandingProps) {
  const steps = [
    {
      num: "1",
      text: messages.howItWorks.step1,
      icon: (
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.75}
          strokeLinecap="round"
          strokeLinejoin="round"
          className="h-4 w-4"
        >
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
          <polyline points="14 2 14 8 20 8" />
          <path d="M12 18v-6" />
          <path d="m9 15 3-3 3 3" />
        </svg>
      ),
    },
    {
      num: "2",
      text: messages.howItWorks.step2,
      icon: (
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.75}
          strokeLinecap="round"
          strokeLinejoin="round"
          className="h-4 w-4"
        >
          <line x1="4" x2="20" y1="21" y2="21" />
          <line x1="4" x2="20" y1="14" y2="14" />
          <line x1="4" x2="20" y1="7" y2="7" />
          <circle cx="9" cy="7" r="2" />
          <circle cx="15" cy="14" r="2" />
          <circle cx="10" cy="21" r="2" />
        </svg>
      ),
    },
    {
      num: "3",
      text: messages.howItWorks.step3,
      icon: (
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.75}
          strokeLinecap="round"
          strokeLinejoin="round"
          className="h-4 w-4"
        >
          <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10" />
          <path d="m9 12 2 2 4-4" />
        </svg>
      ),
    },
  ];

  const trustChips = [
    messages.landing.trustItems.quotes,
    messages.landing.trustItems.lawyerFlags,
    messages.landing.trustItems.bilingual,
  ];

  const handleSampleClick = (event: React.MouseEvent<HTMLAnchorElement>) => {
    if (
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey ||
      event.button !== 0
    ) {
      return;
    }
    event.preventDefault();
    onOpenSample();
  };

  return (
    <div className="relative mx-auto w-full max-w-[960px] py-6 sm:py-12">
      {/* Subtle ambient teal gradient glow behind the hero */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 -top-6 -z-10 h-[360px] overflow-hidden"
      >
        <div className="hero-ambient-glow mx-auto h-full max-w-[820px] rounded-full blur-3xl" />
      </div>

      <div className="space-y-8 sm:space-y-10">
        {/* 1. Hero */}
        <section
          aria-labelledby="landing-hero-heading"
          className="animate-section-in mx-auto max-w-2xl text-center space-y-4"
        >
          <div className="inline-flex items-center gap-2 rounded-full border border-accent-primary/25 bg-accent-soft px-3.5 py-1 text-xs font-semibold text-accent-primary">
            <span className="h-1.5 w-1.5 rounded-full bg-accent-primary" aria-hidden="true" />
            <span>{messages.landing.badge}</span>
          </div>

          <h2
            id="landing-hero-heading"
            className="text-3xl sm:text-5xl font-bold tracking-tight text-text-primary leading-[1.15]"
          >
            {messages.landing.headline}
          </h2>

          <p className="mx-auto max-w-xl text-sm sm:text-base text-text-secondary leading-relaxed">
            {messages.landing.subtitle}
          </p>
        </section>

        {/* 2 & 3. Main Upload Card + Instant Sample Link */}
        <div
          className="animate-section-in space-y-4"
          style={{ animationDelay: "70ms" }}
        >
          <DocumentPane
            variant="landing"
            messages={messages.documentPane}
            locale={locale}
            status={docStatus}
            uploadProgress={uploadProgress}
            uploadStage={uploadStage}
            uploadingFilename={uploadingFilename}
            error={docError}
            documentData={documentData}
            selectedClause={selectedClause}
            highlightRanges={highlightRanges}
            onFileSelected={onFileSelected}
            onReset={onReset}
            isLoadExistingError={isLoadExistingError}
            onRetryLoadExisting={onRetryLoadExisting}
          />

          <div className="flex justify-center pt-1">
            <a
              href={`/?documentId=${SAMPLE_DOCUMENT_ID}`}
              onClick={handleSampleClick}
              className="inline-flex items-center gap-2 rounded-full border border-border-default bg-surface-panel px-4 py-2 text-xs sm:text-sm font-medium text-text-primary shadow-xs hover:border-accent-primary hover:bg-surface-subtle tab-transition focus-visible:ring-2 focus-visible:ring-accent-primary focus:outline-none"
            >
              <span>{messages.landing.sampleCta}</span>
              <svg
                aria-hidden="true"
                viewBox="0 0 20 20"
                fill="currentColor"
                className="h-4 w-4 text-accent-primary shrink-0"
              >
                <path
                  fillRule="evenodd"
                  d="M3 10a.75.75 0 0 1 .75-.75h10.638L10.23 5.29a.75.75 0 1 1 1.04-1.08l5.5 5.25a.75.75 0 0 1 0 1.08l-5.5 5.25a.75.75 0 1 1-1.04-1.08l4.158-3.96H3.75A.75.75 0 0 1 3 10Z"
                  clipRule="evenodd"
                />
              </svg>
            </a>
          </div>
        </div>

        {/* 4. Three Step Cards in a Row */}
        <section
          aria-label={messages.howItWorks.title}
          className="animate-section-in grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-5"
          style={{ animationDelay: "120ms" }}
        >
          {steps.map((step) => (
            <div
              key={step.num}
              className="landing-step-card rounded-[20px] border border-border-default p-5 sm:p-6 flex flex-col gap-3"
            >
              <div className="flex items-center justify-between">
                <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-accent-soft text-accent-primary text-xs font-bold">
                  {step.num}
                </span>
                <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-surface-subtle text-accent-primary">
                  {step.icon}
                </span>
              </div>
              <p className="text-sm font-medium text-text-primary leading-relaxed">
                {step.text}
              </p>
            </div>
          ))}
        </section>

        {/* 5. Trust Row of Three Short Chips */}
        <div
          className="animate-section-in flex flex-wrap items-center justify-center gap-2.5 sm:gap-3 pt-1"
          style={{ animationDelay: "150ms" }}
        >
          {trustChips.map((chipText) => (
            <span
              key={chipText}
              className="inline-flex items-center gap-1.5 rounded-full border border-border-default bg-surface-panel px-3.5 py-1.5 text-xs sm:text-[13px] font-medium text-text-secondary shadow-2xs"
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 16 16"
                fill="currentColor"
                className="h-3.5 w-3.5 shrink-0 text-accent-primary"
              >
                <path
                  fillRule="evenodd"
                  d="M12.416 3.376a.75.75 0 0 1 .208 1.04l-5 7.5a.75.75 0 0 1-1.154.114l-3-3a.75.75 0 0 1 1.06-1.06l2.353 2.353 4.493-6.74a.75.75 0 0 1 1.04-.207Z"
                  clipRule="evenodd"
                />
              </svg>
              <span>{chipText}</span>
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
