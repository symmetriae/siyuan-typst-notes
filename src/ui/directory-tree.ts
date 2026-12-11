import {listDocDirectory, type DocDirectoryEntry} from "../siyuan/api";
import {directoryPathFromEntryPath, normalizeDirectoryPath} from "../siyuan/markdown";

interface DirectoryNode {
    id: string;
    name: string;
    path: string;
    children: DirectoryNode[];
    loaded: boolean;
    loading: boolean;
    expanded: boolean;
}

export interface DirectoryTreeLabels {
    root: string;
    loading: string;
    empty: string;
}

export interface DirectoryTreeOptions {
    notebookId: string;
    selectedPath?: string;
    labels?: Partial<DirectoryTreeLabels>;
    onChange?: (path: string) => void;
}

function createRoot(): DirectoryNode {
    return {
        id: "__root__",
        name: "根目录",
        path: "/",
        children: [],
        loaded: false,
        loading: false,
        expanded: true,
    };
}

function entryPath(entry: DocDirectoryEntry): string {
    return directoryPathFromEntryPath(entry.path);
}

export class DirectoryTree {
    readonly element: HTMLElement;
    private readonly statusElement: HTMLElement;
    private readonly listElement: HTMLElement;
    private readonly onChange?: (path: string) => void;
    private readonly labels: DirectoryTreeLabels;
    private readonly nodes = new Map<string, DirectoryNode>();
    private root = createRoot();
    private notebookId = "";
    private selectedPath = "/";
    private token = 0;
    private error = "";

    constructor(options: DirectoryTreeOptions) {
        this.onChange = options.onChange;
        this.labels = {
            root: options.labels?.root || "根目录",
            loading: options.labels?.loading || "正在加载目录…",
            empty: options.labels?.empty || "当前目录下没有子目录。",
        };
        this.element = document.createElement("div");
        this.element.className = "typst-directory-tree";
        this.element.innerHTML = `
            <div class="typst-directory-tree__status" data-role="status"></div>
            <ul class="typst-directory-tree__list" data-role="list"></ul>
        `;
        this.statusElement = this.element.querySelector<HTMLElement>('[data-role="status"]')!;
        this.listElement = this.element.querySelector<HTMLElement>('[data-role="list"]')!;
        this.element.addEventListener("click", this.onClick);
        this.root.name = this.labels.root;
        this.nodes.set(this.root.id, this.root);
        void this.setNotebook(options.notebookId, options.selectedPath);
    }

    getPath(): string {
        return this.selectedPath;
    }

    async setNotebook(notebookId: string, selectedPath = "/"): Promise<void> {
        this.token += 1;
        const token = this.token;
        this.notebookId = notebookId;
        this.selectedPath = "/";
        this.error = "";
        this.root = createRoot();
        this.root.name = this.labels.root;
        this.nodes.clear();
        this.nodes.set(this.root.id, this.root);
        this.render();
        if (!notebookId) {
            this.render();
            return;
        }
        await this.revealPath(normalizeDirectoryPath(selectedPath), token);
    }

    private async revealPath(path: string, token: number): Promise<void> {
        await this.loadNode(this.root, token);
        if (token !== this.token) {
            return;
        }
        if (path === "/") {
            this.select("/", false);
            return;
        }
        let current = this.root;
        let currentPath = "/";
        for (const segment of path.split("/").filter(Boolean)) {
            currentPath = currentPath === "/" ? `/${segment}` : `${currentPath}/${segment}`;
            const child = current.children.find((node) => node.path === currentPath);
            if (!child) {
                break;
            }
            current = child;
            current.expanded = true;
            this.render();
            await this.loadNode(current, token);
            if (token !== this.token) {
                return;
            }
        }
        this.select(current.path, false);
    }

    private async loadNode(node: DirectoryNode, token: number): Promise<void> {
        if (node.loaded || node.loading || !this.notebookId) {
            return;
        }
        node.loading = true;
        this.render();
        try {
            const entries = await listDocDirectory(this.notebookId, node.path);
            if (token !== this.token) {
                return;
            }
            node.children = entries.map((entry) => {
                const child: DirectoryNode = {
                    id: entry.id,
                    name: entry.name,
                    path: entryPath(entry),
                    children: [],
                    loaded: false,
                    loading: false,
                    expanded: false,
                };
                this.nodes.set(child.id, child);
                return child;
            });
            node.loaded = true;
            this.error = "";
        } catch (error) {
            if (token !== this.token) {
                return;
            }
            this.error = error instanceof Error ? error.message : String(error);
        } finally {
            if (token === this.token) {
                node.loading = false;
                this.render();
            }
        }
    }

    private select(path: string, notify = true) {
        this.selectedPath = normalizeDirectoryPath(path);
        this.render();
        if (notify) {
            this.onChange?.(this.selectedPath);
        }
    }

    private render() {
        this.listElement.replaceChildren();
        if (this.root.loaded && !this.root.children.length && !this.root.loading) {
            const empty = document.createElement("li");
            empty.className = "typst-directory-tree__empty";
            empty.textContent = this.labels.empty;
            this.listElement.append(empty);
        } else {
            this.listElement.append(this.renderNode(this.root));
        }
        const loading = this.root.loading;
        this.statusElement.textContent = this.error || (loading ? this.labels.loading : "");
        this.statusElement.hidden = !this.statusElement.textContent;
        this.statusElement.dataset.kind = this.error ? "error" : "muted";
    }

    private renderNode(node: DirectoryNode): HTMLElement {
        const item = document.createElement("li");
        item.className = "typst-directory-tree__item";
        const row = document.createElement("div");
        row.className = "typst-directory-tree__row";
        row.dataset.action = "select";
        row.dataset.nodeId = node.id;
        row.title = node.path;
        if (node.path === this.selectedPath) {
            row.classList.add("typst-directory-tree__row--selected");
        }
        if (node.loading) {
            row.classList.add("typst-directory-tree__row--loading");
        }

        const canExpand = !node.loaded || node.loading || node.children.length > 0;
        if (canExpand) {
            const expander = document.createElement("button");
            expander.type = "button";
            expander.className = "typst-directory-tree__expander";
            expander.dataset.action = "expand";
            expander.dataset.nodeId = node.id;
            expander.textContent = node.expanded ? "▾" : "▸";
            expander.setAttribute("aria-label", node.expanded ? "折叠目录" : "展开目录");
            row.append(expander);
        } else {
            const spacer = document.createElement("span");
            spacer.className = "typst-directory-tree__spacer";
            row.append(spacer);
        }

        const name = document.createElement("span");
        name.className = "typst-directory-tree__name";
        name.textContent = node.name;
        row.append(name);
        item.append(row);

        if (node.expanded && node.children.length) {
            const children = document.createElement("ul");
            children.className = "typst-directory-tree__children";
            node.children.forEach((child) => children.append(this.renderNode(child)));
            item.append(children);
        }
        return item;
    }

    private readonly onClick = (event: MouseEvent) => {
        const target = event.target as HTMLElement;
        const expander = target.closest<HTMLElement>('[data-action="expand"]');
        if (expander) {
            event.preventDefault();
            event.stopPropagation();
            const node = this.nodes.get(expander.dataset.nodeId || "");
            if (!node) {
                return;
            }
            node.expanded = !node.expanded;
            this.render();
            if (node.expanded) {
                void this.loadNode(node, this.token);
            }
            return;
        }
        const row = target.closest<HTMLElement>('[data-action="select"]');
        if (!row) {
            return;
        }
        const node = this.nodes.get(row.dataset.nodeId || "");
        if (node) {
            this.select(node.path);
        }
    };

    destroy() {
        this.token += 1;
        this.element.removeEventListener("click", this.onClick);
        this.nodes.clear();
        this.element.replaceChildren();
    }
}
