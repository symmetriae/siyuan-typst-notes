import type {TypstDiagnostic} from "../constants";
import {escapeHtml} from "../util";

export interface SvgPagesOptions {
    onPageChange?: (page: number, total: number) => void;
    onDiagnosticClick?: (diagnostic: TypstDiagnostic) => void;
    onLinkClick?: (href: string) => void;
    lazy?: boolean;
}

let svgNamespaceCounter = 0;

function inlineSvg(svg: string, prefix: string): SVGSVGElement | null {
    const parsed = new DOMParser().parseFromString(svg, "image/svg+xml");
    const root = parsed.documentElement as unknown as SVGSVGElement;
    if (root.localName !== "svg" || parsed.querySelector("parsererror")) {
        return null;
    }
    const elements = [root, ...Array.from(root.querySelectorAll("*"))];
    const ids = new Map<string, string>();
    for (const element of elements) {
        const id = element.getAttribute("id");
        if (id) {
            const namespaced = `${prefix}${id}`;
            ids.set(id, namespaced);
            element.setAttribute("id", namespaced);
        }
    }
    for (const element of elements) {
        for (const attribute of Array.from(element.attributes)) {
            if (attribute.name.startsWith("on")) {
                element.removeAttribute(attribute.name);
                continue;
            }
            let value = attribute.value;
            // Only href-style attributes contain SVG fragment references. Color
            // values such as fill="#ffffff" must not be namespaced.
            if ((attribute.name === "href" || attribute.name === "xlink:href") && value.startsWith("#")) {
                value = `#${prefix}${value.slice(1)}`;
            }
            value = value.replace(/url\(#([^)]+)\)/g, (_match, id: string) => `url(#${ids.get(id) || `${prefix}${id}`})`);
            if (attribute.name === "aria-labelledby" || attribute.name === "aria-describedby") {
                value = value.split(/\s+/).map((id) => ids.get(id) || id).join(" ");
            }
            if (value !== attribute.value) {
                attribute.value = value;
            }
        }
    }
    root.querySelectorAll("style").forEach((style) => {
        let css = style.textContent || "";
        ids.forEach((namespaced, id) => {
            css = css.split(`#${id}`).join(`#${namespaced}`);
        });
        style.textContent = css;
    });
    root.querySelectorAll("script").forEach((script) => script.remove());
    root.classList.add("typst-page__svg", "typst-page__image");
    return root;
}

/**
 * Renders Typst SVG pages inline so document links remain interactive. SVG ids
 * are namespaced per page because several Typst blocks can live in one note.
 */
export class SvgPagesView {
    readonly element: HTMLElement;
    private pagesElement: HTMLElement;
    private urls: string[] = [];
    private total = 0;
    private current = 1;
    private options: SvgPagesOptions;
    private namespace = `typst-svg-${++svgNamespaceCounter}`;

    constructor(options: SvgPagesOptions = {}) {
        this.options = options;
        this.element = document.createElement("div");
        this.element.className = "typst-pages";
        this.pagesElement = document.createElement("div");
        this.pagesElement.className = "typst-pages__list";
        this.element.append(this.pagesElement);
    }

    setPages(svgPages: string[]) {
        this.revoke();
        this.pagesElement.replaceChildren();
        this.total = svgPages.length;
        this.current = 1;
        this.element.classList.toggle("typst-pages--empty", this.total === 0);
        svgPages.forEach((svg, index) => {
            const page = document.createElement("div");
            page.className = "typst-page";
            page.dataset.page = String(index + 1);
            const root = inlineSvg(svg, `${this.namespace}-${index + 1}-`);
            if (root) {
                root.setAttribute("role", "img");
                root.setAttribute("aria-label", `Typst 第 ${index + 1} 页`);
                root.querySelectorAll("a").forEach((anchor) => {
                    const href = anchor.getAttribute("href")
                        || anchor.getAttributeNS("http://www.w3.org/1999/xlink", "href");
                    if (href?.startsWith("siyuan://blocks/") && this.options.onLinkClick) {
                        anchor.addEventListener("click", (event) => {
                            event.preventDefault();
                            this.options.onLinkClick?.(href);
                        });
                    }
                });
                page.append(root);
            } else {
                const image = document.createElement("img");
                image.className = "typst-page__image";
                image.alt = `Typst 第 ${index + 1} 页`;
                image.draggable = false;
                if (this.options.lazy !== false) {
                    image.loading = "lazy";
                }
                const url = URL.createObjectURL(new Blob([svg], {type: "image/svg+xml"}));
                this.urls.push(url);
                image.src = url;
                page.append(image);
            }
            this.pagesElement.append(page);
        });
        this.options.onPageChange?.(this.current, this.total);
    }

    clear() {
        this.revoke();
        this.pagesElement.replaceChildren();
        this.total = 0;
    }

    setZoom(zoom: number) {
        this.pagesElement.style.width = `${Math.round(zoom * 100)}%`;
    }

    get pageCount(): number {
        return this.total;
    }

    goTo(page: number) {
        const target = Math.max(1, Math.min(this.total, page));
        const element = this.pagesElement.querySelector<HTMLElement>(`[data-page="${target}"]`);
        if (!element) {
            return;
        }
        element.scrollIntoView({block: "start", behavior: "smooth"});
        this.current = target;
        this.options.onPageChange?.(this.current, this.total);
    }

    private revoke() {
        this.urls.forEach((url) => URL.revokeObjectURL(url));
        this.urls = [];
    }

    destroy() {
        this.revoke();
        this.element.remove();
    }
}

export function renderDiagnostics(
    container: HTMLElement,
    diagnostics: TypstDiagnostic[],
    onClick?: (diagnostic: TypstDiagnostic) => void,
): void {
    container.replaceChildren();
    if (!diagnostics.length) {
        container.hidden = true;
        return;
    }
    container.hidden = false;
    const errors = diagnostics.filter((item) => item.severity === "error");
    const warnings = diagnostics.filter((item) => item.severity === "warning");
    const list = errors.length ? errors : warnings;
    const box = document.createElement("div");
    box.className = errors.length ? "typst-diagnostics typst-diagnostics--error" : "typst-diagnostics typst-diagnostics--warning";
    const header = document.createElement("div");
    header.className = "typst-diagnostics__header";
    header.textContent = errors.length
        ? `编译失败 · ${errors.length} 个错误${warnings.length ? `，${warnings.length} 个警告` : ""}`
        : `${warnings.length} 个警告`;
    box.append(header);
    const items = document.createElement("ul");
    items.className = "typst-diagnostics__list";
    list.slice(0, 6).forEach((item) => {
        const li = document.createElement("li");
        li.className = "typst-diagnostics__item";
        if (onClick) {
            li.classList.add("typst-diagnostics__item--clickable");
            li.addEventListener("click", () => onClick(item));
        }
        const location = item.line
            ? `第 ${item.line} 行${item.column ? `:${item.column}` : ""}`
            : "";
        li.innerHTML = `<span class="typst-diagnostics__location">${escapeHtml(location)}</span><span class="typst-diagnostics__message">${escapeHtml(item.message)}</span>${
            item.hints.length
                ? `<span class="typst-diagnostics__hints">${item.hints.map((hint) => escapeHtml(hint)).join("<br>")}</span>`
                : ""
        }`;
        items.append(li);
    });
    box.append(items);
    container.append(box);
}

export function loadingMarkup(text: string): string {
    return `<div class="typst-loading"><span class="typst-loading__spinner"></span><span>${escapeHtml(text)}</span></div>`;
}
