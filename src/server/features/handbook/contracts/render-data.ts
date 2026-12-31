/**
 * K2 collector outputs fed by the render sidecar (render, axe, Lighthouse) and
 * the engine-side additions around them (media sizes, CrUX field data). Split
 * from `collectors.ts` in 1.5.1 to keep that file under the line limit;
 * `CollectedData` there references these types.
 */

export type RenderData = {
  pages: ReadonlyArray<{
    url: string;
    js: {
      finalUrl: string;
      status: number | null;
      renderedKey: string;
      words: number;
      requests: ReadonlyArray<{
        url: string;
        resourceType: string;
        status: number | null;
        /** Started before the load event (Resource Timing); absent from older sidecars. 1.1.0 */
        beforeLoad?: boolean;
        /** Bytes over the wire (Resource Timing `transferSize`, else body size). 1.5.0 */
        transferBytes?: number | null;
        /** Recorded then aborted by the sidecar (beacon or media; robots 1.11.0). 1.5.0 */
        aborted?: "beacon" | "media" | "robots" | null;
        /** Resource Timing `nextHopProtocol` (h2, h3, http/1.1). 1.5.0 */
        protocol?: string | null;
      }>;
      /** Σ transferBytes + declared size of media that loads with the page. 1.5.0 */
      pageWeightBytes?: number | null;
      /** Rendered `<video>` / video iframe layout facts (FULL-READ §3.12). 1.5.0 */
      mediaElements?: ReadonlyArray<RenderedMediaElement>;
      /** Same-host links present only in the rendered DOM (second crawl pass). 1.5.0 */
      renderOnlyLinks?: readonly string[];
      opacityZeroWords: number;
      /** Main-root visible words by the sidecar's opacity walker: the P2-07 denominator (WO-B19-006). 1.11.0 */
      mainWords?: number;
      /**
       * Effect of robots-blocked same-host requests (P3-20, WO-B19-004): a
       * second render with those requests aborted, compared on main-content
       * text. Template samples with blocked requests only. 1.11.0
       */
      robotsBlocked?: {
        urls: readonly string[];
        wordsNormal: number;
        wordsBlocked: number;
        /** Main text equal (word-set Jaccard ≥ 0.98 and word counts within 2 %). */
        sameContent: boolean;
        /** Up to 5 text lines present only in the normal render. */
        missing: readonly string[];
        /**
         * The text differs only in a suggestions block ("You may also like");
         * the page's own text is the same. Additive, not K3 (ADR-047).
         */
        onlySuggestions?: boolean;
      };
      /**
       * Words of suggestion blocks that only JavaScript adds; measured where
       * P2-01 would open. Additive, not K3 (ADR-047).
       */
      suggestionWords?: number;
      /** `<form>` count in the rendered DOM (P2-08 JS-only forms). 1.3.0 */
      forms?: number;
      /**
       * Numbers that differ between raw and rendered text at the same context
       * (SUPP-04: prices / counts rewritten by JS). Computed by the engine from
       * both bodies; checks cannot read stored bodies. 1.5.1
       */
      numericMismatches?: ReadonlyArray<{
        raw: string;
        rendered: string;
        context: string;
      }>;
      /**
       * SUPP-19 texts visible in the raw HTML but absent from the rendered
       * visible text (JS removed them → hidden). Engine-side. 1.7.0
       */
      aiAddressedRemoved?: readonly string[];
      firstScreenActions: ReadonlyArray<{
        tag: string;
        text: string;
        href: string | null;
      }>;
    };
    noJs: {
      status: number | null;
      nojsKey: string;
      words: number;
      /** Words at opacity:0 with JavaScript off (K3 field of the no-JS render). 1.6.0 */
      opacityZeroWords?: number;
    };
    firstScreenKey: string | null;
    consoleErrors: readonly string[];
    /** axe facts read on this page load; absent = the axe unit reads the page itself. */
    axe?: AxeData["pages"][number];
  }>;
  /**
   * Size of each media URL seen on rendered pages, from HEAD or a 1-byte
   * Range request (engine-side; the sidecar aborts media bodies). 1.5.1
   */
  mediaSizes?: ReadonlyArray<{
    url: string;
    bytes: number | null;
    method: "head" | "range" | "unknown";
  }>;
  /**
   * Live pages the render did not read, with the reason (WO-B27-090: the
   * render time limit, or the sidecar's per-page failure). Absent = every
   * live page rendered. Additive, not K3; 1.11.0 kept (ADR-041)
   */
  unrendered?: ReadonlyArray<{ url: string; reason: string }>;
};

/** One `<video>` or video `<iframe>` after render. 1.5.0 */
export type RenderedMediaElement = {
  kind: "video" | "iframe";
  src: string | null;
  /** Intersects the first mobile viewport. */
  firstScreen: boolean;
  /** Has width/height attributes or a computed `aspect-ratio` (no layout shift). */
  reservedSize: boolean;
};

export type AxeData = {
  pages: ReadonlyArray<{
    url: string;
    violations: ReadonlyArray<{
      id: string;
      impact: "minor" | "moderate" | "serious" | "critical" | null;
      help: string;
      nodes: number;
      sampleTargets: readonly string[];
      /** Visible text of the sample nodes, ≤120 chars each, same order (P8-02). 1.3.0 */
      sampleTexts?: readonly string[];
    }>;
  }>;
  /** Pages axe did not read, with the reason; absent = none. 1.15.0 (ADR-046) */
  missed?: ReadonlyArray<{ url: string; reason: string }>;
};

export type LighthouseData = {
  pages: ReadonlyArray<{
    url: string;
    formFactor: "mobile" | "desktop";
    environment: string;
    performance: number | null;
    lcpMs: number | null;
    cls: number | null;
    tbtMs: number | null;
    lcpElement: string | null;
    storageKey: string | null;
    /** Lighthouse `render-blocking-resources` items (P7-05). 1.3.0 */
    renderBlocking?: ReadonlyArray<{ url: string; wastedMs: number }>;
    /** Lighthouse `uses-text-compression` items (SUPP-30, WO-B28-002 #13). Additive, 1.12.0 */
    uncompressed?: ReadonlyArray<{
      url: string;
      totalBytes: number;
      wastedBytes: number;
    }>;
  }>;
  /** Pages whose run failed, with the reason; absent = none. 1.15.0 (ADR-046) */
  missed?: ReadonlyArray<{ url: string; reason: string }>;
  /**
   * CrUX field data (p75), url = null for the origin record. Absent when no
   * CrUX key is configured; a row with all-null metrics = no CrUX data. 1.5.1
   */
  field?: ReadonlyArray<{
    url: string | null;
    formFactor: "PHONE" | "DESKTOP";
    lcpMs: number | null;
    cls: number | null;
    inpMs: number | null;
  }>;
};

/**
 * WO-B28-004 (ADR-042): certificate facts of the canonical host, read once
 * per run by the sidecar `POST /tls` (SUPP-28). 1.12.0
 */
export type CertificateData = {
  host: string;
  /** Certificate `notAfter`, ISO 8601. */
  validTo: string;
  subject: string | null;
  altNames: readonly string[];
  /** Negotiated protocol, e.g. `TLSv1.3`; null when not reported. */
  protocol: string | null;
  /** When the sidecar read it, ISO 8601: days left count from here, so a replay gives the same answer. */
  readAt: string;
};
