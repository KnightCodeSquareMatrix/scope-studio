declare module "simple-mind-map" {
  export interface MindMapTag {
    text: string;
    style?: {
      fill?: string;
      color?: string;
      radius?: number;
      fontSize?: number;
      height?: number;
      paddingX?: number;
      [key: string]: unknown;
    };
  }

  export interface MindMapNodePayload {
    text?: string;
    uid?: string;
    expand?: boolean;
    isActive?: boolean;
    richText?: boolean;
    tag?: Array<string | MindMapTag>;
    note?: string;
    icon?: string[];
    hyperlink?: string;
    hyperlinkTitle?: string;
    fillColor?: string;
    color?: string;
    borderColor?: string;
    borderWidth?: number;
    borderDasharray?: string;
    borderRadius?: number;
    fontSize?: number;
    fontWeight?: string | number;
    lineHeight?: number;
    textDecoration?: string;
    opacity?: number;
    [key: string]: unknown;
  }

  export interface MindMapNodeData {
    data: MindMapNodePayload;
    children?: MindMapNodeData[];
  }

  export interface MindMapViewTransformData {
    transform: Record<string, unknown>;
    state: {
      scale: number;
      x: number;
      y: number;
      sx: number;
      sy: number;
    };
  }

  export interface MindMapFullData {
    layout?: string;
    root?: MindMapNodeData;
    theme?: {
      template?: string;
      config?: Record<string, unknown>;
    };
    view?: MindMapViewTransformData;
  }

  export interface MindMapNode {
    uid: string;
    isRoot: boolean;
    layerIndex: number;
    width: number;
    height: number;
    parent: MindMapNode | null;
    children: MindMapNode[];
    nodeData: MindMapNodeData;
    getData(key?: string): unknown;
    setText(text: string, richText?: boolean): void;
    setData(data: Record<string, unknown>): void;
    setStyle(prop: string, value: unknown): void;
    setStyles(styles: Record<string, unknown>): void;
    highlight(): void;
    closeHighlight(): void;
    [key: string]: unknown;
  }

  export interface MindMapView {
    scale: number;
    x: number;
    y: number;
    fit(getRbox?: () => unknown, enlarge?: boolean, fitPadding?: number): void;
    enlarge(cx?: number, cy?: number, isTouchPad?: boolean): void;
    narrow(cx?: number, cy?: number, isTouchPad?: boolean): void;
    setScale(scale: number, cx?: number, cy?: number): void;
    translateXY(x: number, y: number): void;
    translateX(step: number): void;
    translateXTo(x: number): void;
    translateY(step: number): void;
    translateYTo(y: number): void;
    reset(): void;
    getTransformData(): MindMapViewTransformData;
    setTransformData(viewData: MindMapViewTransformData): void;
  }

  export interface MindMapSearchPlugin {
    isSearching: boolean;
    searchText: string;
    matchNodeList: MindMapNode[];
    currentIndex: number;
    search(text: string, callback?: () => void): void;
    searchNext(callback?: () => void, index?: number): void;
    jump(index: number, callback?: () => void): void;
    endSearch(): void;
    replace(replaceText: string, jumpNext?: boolean): void;
    replaceAll(replaceText: string): void;
  }

  export interface MindMapMiniMapResult {
    getImgUrl: (callback: (url: string) => void) => Promise<void>;
    svgHTML: string;
    viewBoxStyle: {
      left: string;
      top: string;
      right: string;
      bottom: string;
    };
    miniMapBoxScale: number;
    miniMapBoxLeft: number;
    miniMapBoxTop: number;
  }

  export interface MindMapMiniMapPlugin {
    calculationMiniMap(boxWidth: number, boxHeight: number): MindMapMiniMapResult;
    onMousedown(e: MouseEvent): void;
    onMousemove(e: MouseEvent, sensitivityNum?: number): void;
    onMouseup(): void;
    onViewBoxMousedown(e: MouseEvent): void;
    onViewBoxMousemove(e: MouseEvent): void;
  }

  export interface MindMapOptions {
    el: HTMLElement | null;
    data?: MindMapNodeData | null;
    viewData?: MindMapViewTransformData | null;
    readonly?: boolean;
    layout?: string;
    theme?: string;
    themeConfig?: Record<string, unknown>;
    scaleRatio?: number;
    minZoomRatio?: number;
    maxZoomRatio?: number;
    mouseScaleCenterUseMousePosition?: boolean;
    mousewheelAction?: "zoom" | "move";
    mousewheelMoveStep?: number;
    mousewheelZoomActionReverse?: boolean;
    defaultInsertSecondLevelNodeText?: string;
    defaultInsertBelowSecondLevelNodeText?: string;
    isShowExpandNum?: boolean;
    alwaysShowExpandBtn?: boolean;
    notShowExpandBtn?: boolean;
    enableShortcutOnlyWhenMouseInSvg?: boolean;
    customCheckEnableShortcut?: ((e: KeyboardEvent) => boolean) | null;
    initRootNodePosition?: [number | string, number | string] | null;
    fit?: boolean;
    fitPadding?: number;
    isDisableDrag?: boolean;
    enableFreeDrag?: boolean;
    createNewNodeBehavior?: "default" | "notActive" | "activeOnly";
    hoverRectColor?: string;
    hoverRectPadding?: number;
    selectTextOnEnterEditText?: boolean;
    deleteNodeActive?: boolean;
    enableAutoEnterTextEditWhenKeydown?: boolean;
    isUseCustomNodeContent?: boolean;
    customCreateNodeContent?: ((node: MindMapNode) => HTMLElement | null) | null;
    beforeTextEdit?: ((node: MindMapNode) => boolean | Promise<boolean>) | null;
    beforeDragStart?: ((nodeList: MindMapNode[]) => boolean) | null;
    beforeDragEnd?:
      | ((info: {
          overlapNodeUid?: string;
          prevNodeUid?: string;
          nextNodeUid?: string;
        }) => boolean | Promise<boolean>)
      | null;
    tagsColorMap?: Record<string, string>;
    rainbowLinesConfig?: {
      open?: boolean;
      colorsList?: string[];
    };
    errorHandler?: (code: string, error: unknown) => void;
    [key: string]: unknown;
  }

  export interface MindMapPlugin {
    instanceName: string;
    preload?: boolean;
    pluginOpt?: Record<string, unknown>;
    new (opt: { mindMap: MindMap; pluginOpt?: Record<string, unknown> }): unknown;
  }

  export default class MindMap {
    static pluginList: MindMapPlugin[];
    static instanceCount: number;
    static usePlugin(plugin: MindMapPlugin, opt?: Record<string, unknown>): typeof MindMap;
    static hasPlugin(plugin: MindMapPlugin): number;
    static defineTheme(name: string, config?: Record<string, unknown>): Error | void;
    static removeTheme(name: string): void;
    static extendNodeDataNoStylePropList(list?: string[]): void;
    static resetNodeDataNoStylePropList(): void;

    opt: MindMapOptions;
    el: HTMLElement | null;
    width: number;
    height: number;
    view: MindMapView;
    renderer: {
      root: MindMapNode | null;
      renderTree: MindMapNodeData | null;
      activeNodeList: MindMapNode[];
      findNodeByUid(uid: string): MindMapNode | null;
      moveNodeToCenter(node: MindMapNode, resetScale?: boolean): void;
      [key: string]: unknown;
    };
    command: {
      history: unknown[];
      clearHistory(): void;
      addHistory(): void;
      [key: string]: unknown;
    };
    search?: MindMapSearchPlugin;
    miniMap?: MindMapMiniMapPlugin;
    doExport?: {
      export(type: string, isDownload?: boolean, name?: string, ...args: unknown[]): Promise<unknown>;
      [key: string]: unknown;
    };

    constructor(opt?: MindMapOptions);
    setData(data: MindMapNodeData): void;
    updateData(data: MindMapNodeData): void;
    setFullData(data: MindMapFullData): void;
    getData(withConfig?: false): MindMapNodeData;
    getData(withConfig: true): MindMapFullData;
    getData(withConfig?: boolean): MindMapNodeData | MindMapFullData;
    setTheme(theme: string, notRender?: boolean): void;
    getTheme(): string;
    setThemeConfig(config: Record<string, unknown>, notRender?: boolean): void;
    getCustomThemeConfig(): Record<string, unknown>;
    getThemeConfig(prop?: string): unknown;
    setLayout(layout: string, notRender?: boolean): void;
    getLayout(): string;
    setMode(mode: "readonly" | "edit"): void;
    updateConfig(opt?: Partial<MindMapOptions>): void;
    render(callback?: (() => void) | null, source?: string): void;
    reRender(callback?: (() => void) | null, source?: string): void;
    resize(): void;
    destroy(): void;
    on(event: string, fn: (...args: any[]) => void): void;
    off(event: string, fn: (...args: any[]) => void): void;
    emit(event: string, ...args: unknown[]): void;
    execCommand(name: string, ...args: unknown[]): void;
    export(type: string, isDownload?: boolean, name?: string, ...args: unknown[]): Promise<unknown>;
    addPlugin(plugin: MindMapPlugin, opt?: Record<string, unknown>): void;
    removePlugin(plugin: MindMapPlugin): void;
  }
}

declare module "simple-mind-map/src/plugins/Drag.js" {
  import type { MindMapPlugin } from "simple-mind-map";
  const Drag: MindMapPlugin;
  export default Drag;
}

declare module "simple-mind-map/src/plugins/MiniMap.js" {
  import type { MindMapPlugin } from "simple-mind-map";
  const MiniMap: MindMapPlugin;
  export default MiniMap;
}

declare module "simple-mind-map/src/plugins/Export.js" {
  import type { MindMapPlugin } from "simple-mind-map";
  const Export: MindMapPlugin;
  export default Export;
}

declare module "simple-mind-map/src/plugins/ExportXMind.js" {
  import type { MindMapPlugin } from "simple-mind-map";
  const ExportXMind: MindMapPlugin;
  export default ExportXMind;
}

declare module "simple-mind-map/src/plugins/ExportPDF.js" {
  import type { MindMapPlugin } from "simple-mind-map";
  const ExportPDF: MindMapPlugin;
  export default ExportPDF;
}

declare module "simple-mind-map/src/plugins/Search.js" {
  import type { MindMapPlugin } from "simple-mind-map";
  const Search: MindMapPlugin;
  export default Search;
}

declare module "simple-mind-map/src/plugins/KeyboardNavigation.js" {
  import type { MindMapPlugin } from "simple-mind-map";
  const KeyboardNavigation: MindMapPlugin;
  export default KeyboardNavigation;
}

declare module "simple-mind-map/src/plugins/Select.js" {
  import type { MindMapPlugin } from "simple-mind-map";
  const Select: MindMapPlugin;
  export default Select;
}

declare module "simple-mind-map/src/plugins/Scrollbar.js" {
  import type { MindMapPlugin } from "simple-mind-map";
  const Scrollbar: MindMapPlugin;
  export default Scrollbar;
}

declare module "simple-mind-map/src/plugins/RainbowLines.js" {
  import type { MindMapPlugin } from "simple-mind-map";
  const RainbowLines: MindMapPlugin;
  export default RainbowLines;
}

declare module "simple-mind-map/src/plugins/Watermark.js" {
  import type { MindMapPlugin } from "simple-mind-map";
  const Watermark: MindMapPlugin;
  export default Watermark;
}

declare module "simple-mind-map/src/plugins/TouchEvent.js" {
  import type { MindMapPlugin } from "simple-mind-map";
  const TouchEvent: MindMapPlugin;
  export default TouchEvent;
}
