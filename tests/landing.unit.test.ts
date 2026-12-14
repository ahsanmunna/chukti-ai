import fs from "node:fs";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { EmptyLanding, SAMPLE_DOCUMENT_ID } from "@/components/EmptyLanding";
import type { Messages } from "@/lib/i18n";
import bn from "@/lib/i18n/bn.json";
import en from "@/lib/i18n/en.json";

describe("Phase 9b: EmptyLanding presentation and accessibility", () => {
  const renderLanding = (locale: "en" | "bn") => {
    const messages = (locale === "bn" ? bn : en) as Messages;
    const rawHtml = renderToStaticMarkup(
      React.createElement(EmptyLanding, {
        messages,
        locale,
        docStatus: "idle",
        uploadProgress: 0,
        uploadStage: "uploading",
        uploadingFilename: "",
        docError: null,
        documentData: null,
        selectedClause: null,
        highlightRanges: null,
        onFileSelected: () => {},
        onReset: () => {},
        isLoadExistingError: false,
        onRetryLoadExisting: () => {},
        onOpenSample: () => {},
      }),
    );
    return rawHtml.replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
  };

  it("renders hero, upload card, sample link, 3 steps, and 3 trust chips in English without Playbook form", () => {
    const html = renderLanding("en");

    expect(html).toContain(en.landing.badge);
    expect(html).toContain(en.landing.headline);
    expect(html).toContain(en.landing.subtitle);
    expect(html).toContain(`aria-label="${en.documentPane.title}"`);
    expect(html).toContain(`aria-label="${en.documentPane.dropzoneAriaLabel}"`);
    expect(html).toContain(en.documentPane.chooseFileButton);
    expect(html).toContain(en.documentPane.rulesNote);
    expect(html).toContain(en.documentPane.demoNotice);
    expect(html).toContain(`href="/?documentId=${SAMPLE_DOCUMENT_ID}"`);
    expect(html).toContain(en.landing.sampleCta);
    expect(html).toContain(en.howItWorks.step1);
    expect(html).toContain(en.howItWorks.step2);
    expect(html).toContain(en.howItWorks.step3);
    expect(html).toContain(en.landing.trustItems.quotes);
    expect(html).toContain(en.landing.trustItems.lawyerFlags);
    expect(html).toContain(en.landing.trustItems.bilingual);

    // 5-preference playbook must not appear on the empty landing state
    expect(html).not.toContain("playbook-require-cap");
    expect(html).not.toContain("playbook-max-days");
    expect(html).not.toContain("playbook-ip-ownership");
  });

  it("renders localized landing copy and aria labels in Bangla", () => {
    const html = renderLanding("bn");

    expect(html).toContain(bn.landing.badge);
    expect(html).toContain(bn.landing.headline);
    expect(html).toContain(bn.landing.subtitle);
    expect(html).toContain(`aria-label="${bn.documentPane.title}"`);
    expect(html).toContain(`aria-label="${bn.documentPane.dropzoneAriaLabel}"`);
    expect(html).toContain(bn.documentPane.chooseFileButton);
    expect(html).toContain(bn.landing.sampleCta);
    expect(html).toContain(bn.howItWorks.step1);
    expect(html).toContain(bn.landing.trustItems.quotes);
    expect(html).toContain(bn.landing.trustItems.lawyerFlags);
    expect(html).toContain(bn.landing.trustItems.bilingual);
  });

  it("disables ambient hero glow animation under prefers-reduced-motion in globals.css", () => {
    const css = fs.readFileSync(path.resolve(process.cwd(), "app/globals.css"), "utf8");
    expect(css).toContain(".hero-ambient-glow");
    expect(css).toMatch(/@media\s*\(prefers-reduced-motion:\s*reduce\)[\s\S]*\.hero-ambient-glow\s*\{[\s\S]*animation:\s*none\s*!important/);
  });
});
