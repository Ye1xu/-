const state = {
  campus: null,
  building: null,
  view: "campus",
  currentFloor: null,
  selectedRoomId: null,
  searchIndex: [],
  activeSearchIndex: -1,
  toastTimer: null,
  switchingFloor: false
};

const elements = {
  homeCrumb: document.querySelector("#homeCrumb"),
  buildingCrumb: document.querySelector("#buildingCrumb"),
  contextIntro: document.querySelector(".context-intro"),
  contextEyebrow: document.querySelector("#contextEyebrow"),
  contextTitle: document.querySelector("#contextTitle"),
  contextDescription: document.querySelector("#contextDescription"),
  contextIcon: document.querySelector("#contextIcon"),
  contextCardLabel: document.querySelector("#contextCardLabel"),
  contextCardTitle: document.querySelector("#contextCardTitle"),
  contextCardBody: document.querySelector("#contextCardBody"),
  factRow: document.querySelector("#factRow"),
  searchBox: document.querySelector("#searchBox"),
  searchInput: document.querySelector("#searchInput"),
  searchResults: document.querySelector("#searchResults"),
  quickSearches: document.querySelector("#quickSearches"),
  viewKicker: document.querySelector("#viewKicker"),
  viewTitle: document.querySelector("#viewTitle"),
  floorSwitcher: document.querySelector("#floorSwitcher"),
  mapCard: document.querySelector("#mapCard"),
  campusView: document.querySelector("#campusView"),
  campusSvg: document.querySelector("#campusSvg"),
  buildingView: document.querySelector("#buildingView"),
  floorImageWrap: document.querySelector("#floorImageWrap"),
  floorSvg: document.querySelector("#floorSvg"),
  floorLoading: document.querySelector("#floorLoading"),
  floorGuideText: document.querySelector("#floorGuideText"),
  roomDetail: document.querySelector("#roomDetail"),
  roomDetailFloor: document.querySelector("#roomDetailFloor"),
  roomDetailNumber: document.querySelector("#roomDetailNumber"),
  roomDetailName: document.querySelector("#roomDetailName"),
  closeRoomDetail: document.querySelector("#closeRoomDetail"),
  backToCampus: document.querySelector("#backToCampus"),
  resetView: document.querySelector("#resetView"),
  zoomIn: document.querySelector("#zoomIn"),
  zoomOut: document.querySelector("#zoomOut"),
  zoomReset: document.querySelector("#zoomReset"),
  toast: document.querySelector("#toast"),
  searchResultTemplate: document.querySelector("#searchResultTemplate")
};

const synonymGroups = [
  ["物理", "大学物理", "实验"],
  ["实验", "实验室", "实验中心", "实训室", "实验平台"],
  ["电", "电子", "电路", "电信"],
  ["通信", "现代通信", "移动通信", "通信网"],
  ["信息", "光电信息", "信息处理", "智能信息"],
  ["打印", "3D打印", "工训"],
  ["纳米", "纳米材料"],
  ["制造", "先进制造", "传统制造"],
  ["教师", "休息室"],
  ["大数据", "数据科学", "智能计算"],
  ["实训", "实训室", "实训平台"],
  ["准备室", "实验准备", "实验预备"]
];

const SVG_NAMESPACE = "http://www.w3.org/2000/svg";
const mapControllers = new WeakMap();
const svgAssetCache = new Map();

function normalize(value) {
  return String(value ?? "")
    .toLowerCase()
    .replace(/[（）()·\s\-—_/]/g, "")
    .trim();
}

function getRoomName(room) {
  return room.name || "名称待补充";
}

function getFloor(level) {
  return state.building?.floors.find((floor) => floor.level === Number(level));
}

function createElement(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function createSvgElement(tag, attributes = {}, text = "") {
  const node = document.createElementNS(SVG_NAMESPACE, tag);

  Object.entries(attributes).forEach(([name, value]) => {
    if (value !== undefined && value !== null) {
      node.setAttribute(name, String(value));
    }
  });

  if (text) node.textContent = text;
  return node;
}

function loadSvgFragment(source, className) {
  if (!svgAssetCache.has(source)) {
    svgAssetCache.set(
      source,
      fetch(source, { cache: "no-store" }).then(async (response) => {
        if (!response.ok) throw new Error(`SVG 加载失败：${source}`);
        return response.text();
      })
    );
  }

  return svgAssetCache.get(source).then((markup) => {
    const documentNode = new DOMParser().parseFromString(markup, "image/svg+xml");
    const root = documentNode.documentElement;
    if (!root || root.nodeName.toLowerCase() !== "svg" || documentNode.querySelector("parsererror")) {
      throw new Error(`SVG 格式无效：${source}`);
    }

    const group = createSvgElement("g", { class: className });
    [...root.childNodes].forEach((node) => {
      group.append(document.importNode(node, true));
    });
    return group;
  });
}

function attachMapNavigation(svg, contentSelector, maxScale = 4) {
  if (mapControllers.has(svg)) return mapControllers.get(svg);

  const controller = {
    scale: 1,
    x: 0,
    y: 0,
    pointers: new Map(),
    pinch: null,
    moved: false,
    update,
    reset,
    zoomBy
  };
  mapControllers.set(svg, controller);
  svg.style.touchAction = "none";

  function getViewBox() {
    const [, , width, height] = svg.getAttribute("viewBox").split(/\s+/).map(Number);
    return { width, height };
  }

  function getLocalPoint(clientX, clientY) {
    const rect = svg.getBoundingClientRect();
    const viewBox = getViewBox();
    return {
      x: ((clientX - rect.left) / rect.width) * viewBox.width,
      y: ((clientY - rect.top) / rect.height) * viewBox.height
    };
  }

  function clamp() {
    const viewBox = getViewBox();
    controller.scale = Math.max(1, Math.min(maxScale, controller.scale));
    controller.x = Math.min(0, Math.max(viewBox.width - viewBox.width * controller.scale, controller.x));
    controller.y = Math.min(0, Math.max(viewBox.height - viewBox.height * controller.scale, controller.y));
  }

  function update() {
    clamp();
    const content = svg.querySelector(contentSelector);
    if (!content) return;
    content.style.transformOrigin = "0 0";
    content.style.transform = `translate(${controller.x}px, ${controller.y}px) scale(${controller.scale})`;
    svg.classList.toggle("is-zoomed", controller.scale > 1.01);
    svg.dispatchEvent(new CustomEvent("mapviewchange"));
  }

  function reset() {
    controller.scale = 1;
    controller.x = 0;
    controller.y = 0;
    controller.pointers.clear();
    controller.pinch = null;
    update();
  }

  function zoomBy(factor, focus) {
    const viewBox = getViewBox();
    const nextScale = Math.max(1, Math.min(maxScale, controller.scale * factor));
    if (Math.abs(nextScale - controller.scale) < 0.001) return;
    const focalPoint = focus || { x: viewBox.width / 2, y: viewBox.height / 2 };
    const ratio = nextScale / controller.scale;
    controller.x = focalPoint.x - (focalPoint.x - controller.x) * ratio;
    controller.y = focalPoint.y - (focalPoint.y - controller.y) * ratio;
    controller.scale = nextScale;
    update();
  }

  function beginPinch() {
    if (controller.pointers.size < 2) {
      controller.pinch = null;
      return;
    }

    const points = [...controller.pointers.values()].slice(0, 2);
    const midpoint = getLocalPoint(
      (points[0].clientX + points[1].clientX) / 2,
      (points[0].clientY + points[1].clientY) / 2
    );
    controller.pinch = {
      distance: Math.hypot(points[1].clientX - points[0].clientX, points[1].clientY - points[0].clientY),
      scale: controller.scale,
      x: controller.x,
      y: controller.y,
      midpoint
    };
  }

  svg.addEventListener("pointerdown", (event) => {
    if (event.button !== undefined && event.button !== 0 && event.pointerType === "mouse") return;
    controller.moved = false;
    svg.setPointerCapture?.(event.pointerId);
    controller.pointers.set(event.pointerId, {
      clientX: event.clientX,
      clientY: event.clientY,
      lastX: event.clientX,
      lastY: event.clientY
    });
    if (controller.pointers.size === 2) beginPinch();
  });

  svg.addEventListener("pointermove", (event) => {
    const pointer = controller.pointers.get(event.pointerId);
    if (!pointer) return;

    pointer.clientX = event.clientX;
    pointer.clientY = event.clientY;

    if (controller.pointers.size === 2 && controller.pinch) {
      event.preventDefault();
      const [first, second] = [...controller.pointers.values()].slice(0, 2);
      const distance = Math.hypot(second.clientX - first.clientX, second.clientY - first.clientY);
      const midpoint = getLocalPoint(
        (first.clientX + second.clientX) / 2,
        (first.clientY + second.clientY) / 2
      );
      const nextScale = controller.pinch.scale * (distance / Math.max(1, controller.pinch.distance));
      const ratio = nextScale / controller.pinch.scale;
      controller.scale = nextScale;
      controller.x = midpoint.x - (controller.pinch.midpoint.x - controller.pinch.x) * ratio;
      controller.y = midpoint.y - (controller.pinch.midpoint.y - controller.pinch.y) * ratio;
      controller.moved = true;
      update();
      return;
    }

    if (controller.pointers.size === 1 && controller.scale > 1.01) {
      const viewBox = getViewBox();
      const rect = svg.getBoundingClientRect();
      const deltaX = ((event.clientX - pointer.lastX) / rect.width) * viewBox.width;
      const deltaY = ((event.clientY - pointer.lastY) / rect.height) * viewBox.height;
      if (Math.abs(event.clientX - pointer.lastX) + Math.abs(event.clientY - pointer.lastY) > 1) {
        controller.moved = true;
        controller.x += deltaX;
        controller.y += deltaY;
        update();
      }
    }

    pointer.lastX = event.clientX;
    pointer.lastY = event.clientY;
  });

  function endPointer(event) {
    controller.pointers.delete(event.pointerId);
    controller.pinch = null;
    if (controller.pointers.size >= 2) beginPinch();
  }

  svg.addEventListener("pointerup", endPointer);
  svg.addEventListener("pointercancel", endPointer);
  svg.addEventListener(
    "click",
    (event) => {
      if (!controller.moved) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      controller.moved = false;
    },
    true
  );

  svg.addEventListener(
    "wheel",
    (event) => {
      if (!event.ctrlKey) return;
      event.preventDefault();
      zoomBy(event.deltaY < 0 ? 1.12 : 0.89, getLocalPoint(event.clientX, event.clientY));
    },
    { passive: false }
  );

  return controller;
}

function resetMapTransform(svg) {
  mapControllers.get(svg)?.reset();
}

async function loadData() {
  const dataVersion = Date.now();
  const [campusResponse, buildingResponse] = await Promise.all([
    fetch(`./data/campus.json?v=${dataVersion}`, { cache: "no-store" }),
    fetch(`./data/chongli.json?v=${dataVersion}`, { cache: "no-store" })
  ]);

  if (!campusResponse.ok || !buildingResponse.ok) {
    throw new Error("JSON 数据加载失败");
  }

  const [campus, building] = await Promise.all([
    campusResponse.json(),
    buildingResponse.json()
  ]);

  state.campus = campus;
  state.building = building;
  state.currentFloor = building.floors[0]?.level ?? null;

  state.searchIndex = building.floors.flatMap((floor) =>
    floor.rooms.map((room) => ({
      ...room,
      floor,
      searchable: normalize(
        `${room.number} ${room.name || ""} ${(room.keywords || []).join(" ")} ${floor.label} ${building.name}`
      )
    }))
  );
}

async function initializePage() {
  const roomCount = state.searchIndex.length;
  const factNumbers = elements.factRow.querySelectorAll("strong");
  if (factNumbers[1]) factNumbers[1].textContent = String(state.building.floors.length);
  if (factNumbers[2]) factNumbers[2].textContent = String(roomCount);

  renderQuickSearches();
  renderFloorSwitcher();
  await renderCampusMap();
  bindEvents();
  updateContext("campus");
  await loadMessagesForView();
  applyDeepLink();
}

function renderQuickSearches() {
  elements.quickSearches.replaceChildren();

  state.campus.quickSearches.forEach((query) => {
    const button = createElement("button", "quick-chip", query);
    button.type = "button";
    button.addEventListener("click", () => {
      elements.searchInput.value = query;
      renderSearchResults(query);
      elements.searchInput.focus();
    });
    elements.quickSearches.append(button);
  });
}

async function renderCampusMap() {
  const map = state.campus.map;
  const svg = elements.campusSvg;
  svg.replaceChildren();
  svg.setAttribute("viewBox", `0 0 ${map.width} ${map.height}`);

  const defs = createSvgElement("defs");
  const shadow = createSvgElement("filter", {
    id: "campusBuildingShadow",
    x: "-30%",
    y: "-30%",
    width: "160%",
    height: "180%"
  });
  shadow.append(
    createSvgElement("feDropShadow", {
      dx: "0",
      dy: "5",
      stdDeviation: "5",
      "flood-color": "#3d3229",
      "flood-opacity": "0.13"
    })
  );

  const glow = createSvgElement("filter", {
    id: "chongliGlow",
    x: "-80%",
    y: "-80%",
    width: "260%",
    height: "260%"
  });
  glow.append(
    createSvgElement("feDropShadow", {
      dx: "0",
      dy: "0",
      stdDeviation: "9",
      "flood-color": "#7f1830",
      "flood-opacity": "0.34"
    })
  );
  defs.append(shadow, glow);
  svg.append(defs);
  const content = createSvgElement("g", { class: "campus-content" });
  svg.append(content);

  const backdrop = createSvgElement("rect", {
    x: "0",
    y: "0",
    width: map.width,
    height: map.height,
    rx: "24",
    class: "campus-svg__backdrop"
  });
  content.append(backdrop);

  if (map.baseSvg) {
    const baseMap = await loadSvgFragment(map.baseSvg, "campus-svg__base");
    content.append(baseMap);
  }

  map.zones.forEach((zone) => {
    content.append(
      createSvgElement("rect", {
        x: zone.x,
        y: zone.y,
        width: zone.w,
        height: zone.h,
        rx: zone.rx || 0,
        class: `campus-zone campus-zone--${zone.type}`
      })
    );
  });

  map.roads.forEach((road) => {
    content.append(
      createSvgElement("path", {
        d: road.d,
        class: `campus-road campus-road--${road.type}`,
        "stroke-width": road.w
      })
    );

    if (road.type === "major") {
      content.append(
        createSvgElement("path", {
          d: road.d,
          class: "campus-road__center",
          "stroke-width": Math.max(1.5, road.w * 0.05)
        })
      );
    }
  });

  (map.boundaries || []).forEach((boundary) => {
    content.append(
      createSvgElement("path", {
        d: boundary.d,
        class: `campus-boundary campus-boundary--${boundary.type}`
      })
    );
  });

  map.areas.forEach((area) => {
    const group = createSvgElement("g", {
      class: `campus-area campus-area--${area.kind}`
    });
    group.append(
      createSvgElement("rect", {
        x: area.x,
        y: area.y,
        width: area.w,
        height: area.h,
        rx: area.kind === "track" ? "34" : "10"
      })
    );

    if (area.kind === "track") {
      group.append(
        createSvgElement("rect", {
          x: area.x + 18,
          y: area.y + 24,
          width: area.w - 36,
          height: area.h - 48,
          rx: "25",
          class: "campus-area__inner"
        })
      );
    } else {
      group.append(
        createSvgElement("line", {
          x1: area.x + area.w / 2,
          y1: area.y + 8,
          x2: area.x + area.w / 2,
          y2: area.y + area.h - 8,
          class: "campus-area__line"
        })
      );
    }

    group.append(
      createSvgElement(
        "text",
        {
          x: area.x + area.w / 2,
          y: area.y + area.h / 2 + 4,
          class: "campus-area__label",
          "text-anchor": "middle"
        },
        area.label
      )
    );
    content.append(group);
  });

  if (map.residence) {
    const residenceLayer = createSvgElement("g", { class: "campus-residence" });
    map.residence.units.forEach((unit) => {
      const path = createSvgElement("path", {
        d: [
          `M ${unit.x} ${unit.y + 9}`,
          `V ${unit.y + unit.h - 8}`,
          `Q ${unit.x} ${unit.y + unit.h} ${unit.x + 8} ${unit.y + unit.h}`,
          `H ${unit.x + unit.w - 8}`,
          `Q ${unit.x + unit.w} ${unit.y + unit.h} ${unit.x + unit.w} ${unit.y + unit.h - 8}`,
          `V ${unit.y + 9}`
        ].join(" ")
      });
      residenceLayer.append(path);
      residenceLayer.append(
        createSvgElement(
          "text",
          {
            x: unit.x + unit.w / 2,
            y: unit.y + unit.h / 2 + 3,
            class: "campus-residence__number",
            "text-anchor": "middle"
          },
          unit.label
        )
      );
    });
    content.append(residenceLayer);
  }

  map.buildings.forEach((building) => {
    const isEnabled = building.enabled === true;
    const centerX = building.x + building.w / 2;
    const centerY = building.y + building.h / 2;
    const group = createSvgElement("g", {
      class: `campus-building campus-building--${building.kind}${isEnabled ? " is-enabled" : ""}`,
      "data-building-id": building.id,
      role: isEnabled ? "button" : undefined,
      tabindex: isEnabled ? "0" : undefined,
      "aria-label": isEnabled ? `进入${building.name}` : building.name
    });
    group.append(createSvgElement("title", {}, isEnabled ? `进入${building.name}` : building.name));

    if (isEnabled) {
      group.append(
        createSvgElement("rect", {
          x: building.x - 22,
          y: building.y - 18,
          width: building.w + 44,
          height: building.h + 36,
          rx: "20",
          class: "campus-building__hit"
        })
      );
    }

    if (!map.baseSvg) {
      const buildingShape = building.path
        ? createSvgElement("path", {
            d: building.path,
            class: "campus-building__shape"
          })
        : createSvgElement("rect", {
            x: building.x,
            y: building.y,
            width: building.w,
            height: building.h,
            rx: building.rx || 14,
            class: "campus-building__shape"
          });
      group.append(buildingShape);
    } else if (isEnabled) {
      group.append(
        createSvgElement("rect", {
          x: building.x,
          y: building.y,
          width: building.w,
          height: building.h,
          rx: "8",
          class: "campus-building__focus"
        })
      );
    }

    const nameSize = building.name.length >= 7 ? 16 : 18;
    group.append(
      createSvgElement(
        "text",
        {
          x: centerX,
          y: centerY + (isEnabled ? -2 : 4),
          class: "campus-building__name",
          "font-size": nameSize,
          "text-anchor": "middle"
        },
        building.name
      )
    );

    if (isEnabled) {
      group.append(
        createSvgElement("circle", {
          cx: centerX,
          cy: centerY + 17,
          r: "10",
          class: "campus-building__pulse"
        }),
        createSvgElement("circle", {
          cx: centerX,
          cy: centerY + 17,
          r: "3.2",
          class: "campus-building__dot"
        }),
        createSvgElement(
          "text",
          {
            x: centerX,
            y: building.y + building.h + 15,
            class: "campus-building__hint",
            "text-anchor": "middle"
          },
          "点击进入"
        )
      );
    }

    content.append(group);
  });

  map.gates.forEach((gate) => {
    const group = createSvgElement("g", { class: "campus-gate" });
    const arrowDirection = gate.direction === "south" ? 1 : -1;
    group.append(
      createSvgElement("circle", {
        cx: gate.x,
        cy: gate.y,
        r: "12",
        class: "campus-gate__halo"
      }),
      createSvgElement("path", {
        d:
          arrowDirection > 0
            ? `M ${gate.x - 5} ${gate.y - 4} L ${gate.x} ${gate.y + 3} L ${gate.x + 5} ${gate.y - 4}`
            : `M ${gate.x - 5} ${gate.y + 4} L ${gate.x} ${gate.y - 3} L ${gate.x + 5} ${gate.y + 4}`,
        class: "campus-gate__arrow"
      }),
      createSvgElement(
        "text",
        {
          x: gate.x + (gate.direction === "south" ? 19 : 0),
          y: gate.y + (gate.direction === "south" ? 4 : -19),
          class: "campus-gate__label",
          "text-anchor": "middle"
        },
        gate.name
      )
    );
    content.append(group);
  });

  map.labels.forEach((label) => {
    const group = createSvgElement("g", {
      class: `campus-map-label-group campus-map-label-group--${label.kind}`
    });
    const lines = label.lines || [label.text];
    const lineHeight =
      label.kind === "street" ? 23 : label.kind === "place" ? 18 : 17;
    lines.forEach((line, index) => {
      const text = createSvgElement(
        "text",
        {
          x: label.x,
          y: label.y + (index - (lines.length - 1) / 2) * lineHeight,
          class: `campus-map-label campus-map-label--${label.kind}`,
          "text-anchor": "middle"
        },
        line
      );
      group.append(text);
    });

    if (label.rotate) {
      group.setAttribute("transform", `rotate(${label.rotate} ${label.x} ${label.y})`);
    }
    content.append(group);
  });

  if (map.baseSvg) {
    content.append(
      createSvgElement(
        "text",
        {
          x: "409",
          y: "121",
          class: "campus-map-label campus-map-label--compass",
          "text-anchor": "middle"
        },
        "N"
      )
    );
  } else {
    const compass = createSvgElement("g", {
      class: "campus-compass",
      transform: "translate(276 99)"
    });
    compass.append(
      createSvgElement("circle", { cx: "0", cy: "0", r: "26" }),
      createSvgElement("text", { x: "0", y: "-6", "text-anchor": "middle" }, "N"),
      createSvgElement("path", { d: "M 0 13 L 0 -1 M -4 3 L 0 -3 L 4 3" })
    );
    content.append(compass);
  }

  const legend = createSvgElement("g", { class: "campus-legend" });
  const legendItems = map.legend || [];
  const legendStart = map.baseSvg ? 205 : 160;
  const legendGap = map.baseSvg ? 162 : 135;
  const legendY = map.legendY || (map.baseSvg ? 1235 : 793);
  legendItems.forEach((item, index) => {
    const x = legendStart + index * legendGap;
    if (!map.baseSvg && item.kind === "boundary") {
      legend.append(
        createSvgElement("line", {
          x1: x,
          y1: String(legendY),
          x2: x + 29,
          y2: String(legendY),
          class: "campus-legend__boundary"
        })
      );
    } else if (!map.baseSvg) {
      legend.append(
        createSvgElement("circle", {
          cx: x + 12,
          cy: String(legendY),
          r: "7",
          class: `campus-legend__dot campus-legend__dot--${item.kind}`
        })
      );
    }
    legend.append(
      createSvgElement(
        "text",
        {
          x: x + (map.baseSvg ? 0 : 34),
          y: String(legendY + 4),
          class: "campus-legend__label"
        },
        item.label
      )
    );
  });
  content.append(legend);

  attachMapNavigation(svg, ".campus-content").reset();
}

function renderFloorSwitcher() {
  elements.floorSwitcher.replaceChildren();

  state.building.floors.forEach((floor) => {
    const button = createElement("button", "floor-button", floor.label);
    button.type = "button";
    button.dataset.floor = String(floor.level);
    button.setAttribute("aria-label", `切换到 ${floor.label}`);
    button.classList.toggle("is-active", floor.level === state.currentFloor);
    button.addEventListener("click", () => setFloor(floor.level));
    elements.floorSwitcher.append(button);
  });

  updateMessageFloorBadges();
}

function bindEvents() {
  elements.campusSvg.addEventListener("click", (event) => {
    const building = event.target.closest(".campus-building.is-enabled");
    if (building) enterBuilding();
  });

  elements.campusSvg.addEventListener("keydown", (event) => {
    const building = event.target.closest(".campus-building.is-enabled");
    if (building && (event.key === "Enter" || event.key === " ")) {
      event.preventDefault();
      enterBuilding();
    }
  });

  elements.homeCrumb.addEventListener("click", () => goToCampus());
  elements.backToCampus.addEventListener("click", () => goToCampus());
  elements.resetView.addEventListener("click", () => {
    clearSearch();
    resetMapTransform(elements.campusSvg);
    resetMapTransform(elements.floorSvg);
    goToCampus();
  });

  elements.zoomIn.addEventListener("click", () => {
    const svg = state.view === "campus" ? elements.campusSvg : elements.floorSvg;
    mapControllers.get(svg)?.zoomBy(1.35);
  });

  elements.zoomOut.addEventListener("click", () => {
    const svg = state.view === "campus" ? elements.campusSvg : elements.floorSvg;
    mapControllers.get(svg)?.zoomBy(1 / 1.35);
  });

  elements.zoomReset.addEventListener("click", () => {
    const svg = state.view === "campus" ? elements.campusSvg : elements.floorSvg;
    resetMapTransform(svg);
  });

  elements.closeRoomDetail.addEventListener("click", clearRoomSelection);

  elements.searchInput.addEventListener("input", (event) => {
    renderSearchResults(event.target.value);
  });

  elements.searchInput.addEventListener("keydown", (event) => {
    const resultButtons = [...elements.searchResults.querySelectorAll(".search-result")];

    if (event.key === "ArrowDown" && resultButtons.length) {
      event.preventDefault();
      state.activeSearchIndex = Math.min(state.activeSearchIndex + 1, resultButtons.length - 1);
      setActiveSearchResult(resultButtons);
    }

    if (event.key === "ArrowUp" && resultButtons.length) {
      event.preventDefault();
      state.activeSearchIndex = Math.max(state.activeSearchIndex - 1, 0);
      setActiveSearchResult(resultButtons);
    }

    if (event.key === "Enter" && resultButtons.length) {
      event.preventDefault();
      const index = state.activeSearchIndex >= 0 ? state.activeSearchIndex : 0;
      resultButtons[index]?.click();
    }

    if (event.key === "Escape") {
      closeSearchResults();
      elements.searchInput.blur();
    }
  });

  document.addEventListener("keydown", (event) => {
    const tag = document.activeElement?.tagName;
    const isTyping = tag === "INPUT" || tag === "TEXTAREA";
    if (event.key === "/" && !isTyping) {
      event.preventDefault();
      elements.searchInput.focus();
    }
  });

  document.addEventListener("click", (event) => {
    if (!elements.searchBox.contains(event.target) && !elements.searchResults.contains(event.target)) {
      closeSearchResults();
    }
  });
}

function updateContext(view) {
  const isBuilding = view === "building";
  elements.buildingCrumb.textContent = isBuilding ? state.building.name : "崇礼楼";

  if (isBuilding) {
    elements.contextEyebrow.textContent = "CHONGLI BUILDING · 1F—5F";
    elements.contextTitle.innerHTML = "进入楼内，<br>按层找到房间。";
    elements.contextDescription.textContent =
      "切换楼层查看平面图，点击房间号码即可定位。搜索结果会自动跳转到对应楼层并高亮房间。";
    elements.contextIcon.textContent = "崇";
    elements.contextCardLabel.textContent = "楼内数据";
    elements.contextCardTitle.textContent = "崇礼楼";
    elements.contextCardBody.textContent =
      "当前展示 1F—5F 的房间位置和已采集名称；部门、办事事项、开放时间暂未接入。";

    const facts = elements.factRow.querySelectorAll("strong");
    if (facts[0]) facts[0].textContent = String(state.building.floors.length);
    if (facts[1]) facts[1].textContent = String(state.searchIndex.length);
    if (facts[2]) facts[2].textContent = `${state.building.floors.filter((floor) => floor.rooms.some((room) => room.name)).length}`;
    elements.factRow.querySelectorAll("span").forEach((span, index) => {
      span.textContent = ["楼层", "房间点位", "有名称楼层"][index];
    });
  } else {
    elements.contextEyebrow.textContent = "MINZU UNIVERSITY OF CHINA";
    elements.contextTitle.innerHTML = "从校园地图，<br>找到要去的地方。";
    elements.contextDescription.textContent =
      "点击地图中的可进入楼栋，逐层查看房间位置。当前已接入崇礼楼 1F—5F。";
    elements.contextIcon.textContent = "校";
    elements.contextCardLabel.textContent = "可用范围";
    elements.contextCardTitle.textContent = "校园总览";
    elements.contextCardBody.textContent =
      "当前演示仅开放崇礼楼。楼内数据来自现有房间标识牌和 1F—5F 疏散平面图。";

    const facts = elements.factRow.querySelectorAll("strong");
    if (facts[0]) facts[0].textContent = "1";
    if (facts[1]) facts[1].textContent = String(state.building.floors.length);
    if (facts[2]) facts[2].textContent = String(state.searchIndex.length);
    elements.factRow.querySelectorAll("span").forEach((span, index) => {
      span.textContent = ["可进入楼栋", "楼层", "房间点位"][index];
    });
  }
}

function setView(view) {
  state.view = view;
  const isBuilding = view === "building";
  elements.contextIntro.hidden = isBuilding;

  if (isBuilding) {
    elements.campusView.hidden = true;
    elements.buildingView.hidden = false;
    elements.floorSwitcher.hidden = false;
    elements.backToCampus.hidden = false;
    elements.viewKicker.textContent = "CHONGLI BUILDING";
    elements.viewTitle.textContent = `${state.building.name} · 楼层地图`;
    elements.buildingView.style.animation = "none";
    void elements.buildingView.offsetWidth;
    elements.buildingView.style.animation = "";
  } else {
    elements.campusView.hidden = false;
    elements.buildingView.hidden = true;
    elements.floorSwitcher.hidden = true;
    elements.backToCampus.hidden = true;
    elements.viewKicker.textContent = "CAMPUS MAP";
    elements.viewTitle.textContent = "校园地图";
    elements.campusView.style.animation = "none";
    void elements.campusView.offsetWidth;
    elements.campusView.style.animation = "";
  }

  updateContext(view);
  updateUrl();
}

async function enterBuilding(options = {}) {
  clearSearch();
  clearRoomSelection();
  leaveMessageMode();
  setView("building");
  elements.floorSwitcher.hidden = false;

  const level = options.floor ?? state.currentFloor ?? state.building.floors[0].level;
  await setFloor(level, { force: true });

  if (options.roomId) {
    selectRoom(options.roomId, { fromSearch: true });
  }

  if (options.scroll) {
    elements.mapCard.scrollIntoView({ behavior: "smooth", block: "center" });
  }
}

function goToCampus() {
  clearSearch();
  clearRoomSelection();
  leaveMessageMode();
  resetMapTransform(elements.campusSvg);
  setView("campus");
  loadMessagesForView();
}

async function setFloor(level, options = {}) {
  const floor = getFloor(level);
  if (!floor || state.switchingFloor) return;

  if (!options.force && state.currentFloor === floor.level) {
    highlightFloorButton(floor.level);
    return;
  }

  leaveMessageMode();
  state.switchingFloor = true;
  state.currentFloor = floor.level;
  clearRoomSelection();
  highlightFloorButton(floor.level);
  elements.floorLoading.classList.add("is-visible");
  elements.floorImageWrap.classList.add("is-switching");
  await wait(130);

  try {
    await renderFloorMap(floor);
    elements.floorGuideText.textContent = `${floor.label} 共 ${floor.rooms.length} 个房间点位`;
    await loadMessagesForView();
  } catch (error) {
    console.error(error);
    showToast("楼层矢量图绘制失败，请检查 JSON 数据");
  } finally {
    elements.floorImageWrap.classList.remove("is-switching");
    elements.floorLoading.classList.remove("is-visible");
    state.switchingFloor = false;
    updateUrl();
  }
}

function wait(milliseconds) {
  return new Promise((resolve) => window.setTimeout(resolve, milliseconds));
}

function highlightFloorButton(level) {
  elements.floorSwitcher.querySelectorAll(".floor-button").forEach((button) => {
    button.classList.toggle("is-active", Number(button.dataset.floor) === Number(level));
  });
}

function calculateRoomWidth(floor, room) {
  if (room.w) return room.w;

  const row = floor.rooms
    .filter((candidate) => Math.abs(candidate.y - room.y) < 2.3)
    .sort((a, b) => a.x - b.x);
  const index = row.findIndex((candidate) => candidate.id === room.id);
  const gaps = [];

  if (index > 0) gaps.push((room.x - row[index - 1].x) * 0.84);
  if (index >= 0 && index < row.length - 1) gaps.push((row[index + 1].x - room.x) * 0.84);

  const inferred = gaps.length ? Math.min(...gaps) : floor.maxRoomWidth || 15;
  return Math.max(3.2, Math.min(floor.maxRoomWidth || 16, inferred));
}

function wrapRoomName(name, widthPx, fontSize, maxLines) {
  const characters = Array.from(name);
  const maxCharacters = Math.max(2, Math.floor((widthPx - 4) / (fontSize * 1.02)));
  const lines = [];

  for (let index = 0; index < characters.length; index += maxCharacters) {
    lines.push(characters.slice(index, index + maxCharacters).join(""));
    if (lines.length === maxLines) break;
  }

  const consumed = lines.join("").length;
  if (consumed < characters.length && lines.length) {
    lines[lines.length - 1] = `${lines[lines.length - 1].slice(0, -1)}…`;
  }

  return lines;
}

async function renderFloorMap(floor) {
  const svg = elements.floorSvg;
  const viewWidth = floor.baseWidth || 1000;
  const viewHeight = floor.baseHeight || 700;
  elements.floorImageWrap.style.aspectRatio = `${viewWidth} / ${viewHeight}`;
  svg.replaceChildren();
  svg.setAttribute("viewBox", `0 0 ${viewWidth} ${viewHeight}`);
  svg.setAttribute("aria-label", `${state.building.name} ${floor.label} 房间矢量平面图`);

  const defs = createSvgElement("defs");
  const roomShadow = createSvgElement("filter", {
    id: "floorRoomShadow",
    x: "-30%",
    y: "-30%",
    width: "160%",
    height: "170%"
  });
  roomShadow.append(
    createSvgElement("feDropShadow", {
      dx: "0",
      dy: "2",
      stdDeviation: "2",
      "flood-color": "#41352d",
      "flood-opacity": "0.1"
    })
  );
  defs.append(roomShadow);
  svg.append(defs);
  const content = createSvgElement("g", { class: "floor-content" });
  svg.append(content);

  content.append(
    createSvgElement("rect", {
      x: "0",
      y: "0",
      width: viewWidth,
      height: viewHeight,
      class: "floor-svg__backdrop"
    }),
    createSvgElement(
      "text",
      {
        x: "30",
        y: "48",
        class: "floor-svg__floor-label",
        "text-anchor": "start"
      },
      floor.label
    ),
    createSvgElement(
      "text",
      {
        x: "30",
        y: "70",
        class: "floor-svg__floor-caption",
        "text-anchor": "start"
      },
      "ROOM LOCATOR"
    )
  );

  if (floor.baseSvg) {
    const baseFloor = await loadSvgFragment(floor.baseSvg, "floor-svg__base");
    content.append(baseFloor);
  }

  const layout = floor.baseSvg ? {} : floor.layout || {};
  (layout.zones || []).forEach((zone) => {
    content.append(
      createSvgElement("rect", {
        x: (zone.x / 100) * viewWidth,
        y: (zone.y / 100) * viewHeight,
        width: (zone.w / 100) * viewWidth,
        height: (zone.h / 100) * viewHeight,
        rx: ((zone.rx || 2) / 100) * viewWidth,
        class: "floor-zone"
      })
    );
  });

  (layout.corridors || []).forEach((corridor) => {
    const corridorGroup = createSvgElement("g", { class: "floor-corridor" });
    corridorGroup.append(
      createSvgElement("rect", {
        x: (corridor.x / 100) * viewWidth,
        y: (corridor.y / 100) * viewHeight,
        width: (corridor.w / 100) * viewWidth,
        height: (corridor.h / 100) * viewHeight,
        rx: Math.min(12, ((corridor.h / 100) * viewHeight) / 2)
      })
    );
    content.append(corridorGroup);
  });

  const roomLayer = createSvgElement("g", { class: "floor-room-layer" });

  floor.rooms.forEach((room, index) => {
    const positionedRoom = floor.roomLayout?.find((entry) => entry.number === room.number);
    const width = positionedRoom?.w || calculateRoomWidth(floor, room);
    const height = positionedRoom?.h || room.h || floor.defaultRoomHeight || 8;
    const centerXPercent = positionedRoom?.x ?? room.x;
    const centerYPercent = positionedRoom?.y ?? room.y;
    const centerX = (centerXPercent / 100) * viewWidth;
    const centerY = (centerYPercent / 100) * viewHeight;
    const widthPx = (width / 100) * viewWidth;
    const heightPx = (height / 100) * viewHeight;
    const x = centerX - widthPx / 2;
    const y = centerY - heightPx / 2;
    const markerWidth = widthPx * (floor.baseSvg ? 0.82 : 1);
    const markerHeight = heightPx * (floor.baseSvg ? 0.76 : 1);
    const markerX = centerX - markerWidth / 2;
    const markerY = centerY - markerHeight / 2;
    const group = createSvgElement("g", {
      class: `room-node${room.name ? " has-name" : " is-unknown"}${floor.baseSvg ? " is-base" : ""}`,
      "data-room-id": room.id,
      role: "button",
      tabindex: "0",
      "aria-label": `${room.number} ${getRoomName(room)}，${floor.label}`,
      style: `--delay: ${Math.min(index * 8, 300)}ms`
    });
    group.append(createSvgElement("title", {}, `${room.number} ${getRoomName(room)}`));
    group.append(
      createSvgElement("rect", {
        x,
        y,
        width: widthPx,
        height: heightPx,
        class: "room-hit"
      })
    );
    group.append(
      createSvgElement("rect", {
        x: markerX,
        y: markerY,
        width: markerWidth,
        height: markerHeight,
        rx: Math.min(10, Math.max(3, markerWidth * 0.08)),
        class: "room-shape"
      })
    );

    const numberFontSize = Math.min(19.0, Math.max(10.0, Math.min(widthPx * 0.26, heightPx * 0.28)));
    const nameFontSize = Math.min(12.5, Math.max(6.5, Math.min(widthPx * 0.16, heightPx * 0.17)));
    const maxNameLines = heightPx >= 52 ? 3 : heightPx >= 38 ? 2 : 1;
    const nameLines = wrapRoomName(room.name || "待补充", widthPx, nameFontSize, maxNameLines);
    const nameLineHeight = nameFontSize * 1.16;
    const contentHeight = numberFontSize * 1.08 + 2 + nameLineHeight * nameLines.length;
    const blockTop = centerY - contentHeight / 2;

    group.append(
      createSvgElement(
        "text",
        {
          x: centerX,
          y: blockTop + numberFontSize * 0.86,
          class: "room-number",
          "font-size": numberFontSize,
          "text-anchor": "middle"
        },
        room.number
      )
    );

    nameLines.forEach((line, lineIndex) => {
      group.append(
        createSvgElement(
          "text",
          {
            x: centerX,
            y:
              blockTop +
              numberFontSize * 1.08 +
              2 +
              nameLineHeight * (lineIndex + 0.82),
            class: `room-name-line${room.name ? "" : " is-placeholder"}`,
            "font-size": nameFontSize,
            "text-anchor": "middle"
          },
          line
        )
      );
    });

    group.addEventListener("click", (event) => {
      event.stopPropagation();
      selectRoom(room.id);
    });
    group.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        selectRoom(room.id);
      }
    });
    roomLayer.append(group);
  });

  content.append(roomLayer);

  const north = createSvgElement("g", { class: "floor-north", transform: "translate(58 101)" });
  north.append(
    createSvgElement("path", { d: "M0 16 L0 -10 M-5 -4 L0 -11 L5 -4", class: "floor-north__arrow" }),
    createSvgElement("text", { x: "0", y: "-18", class: "floor-north__label", "text-anchor": "middle" }, "N")
  );
  content.append(north);
  attachMapNavigation(svg, ".floor-content").reset();
}

async function selectRoom(roomId, options = {}) {
  const roomResult = state.searchIndex.find((room) => room.id === roomId);
  if (!roomResult) return;

  if (state.view !== "building") {
    await enterBuilding({
      floor: roomResult.floor.level,
      roomId,
      scroll: options.fromSearch
    });
    return;
  }

  if (state.currentFloor !== roomResult.floor.level) {
    await setFloor(roomResult.floor.level, { force: true });
  }

  state.selectedRoomId = roomId;
  elements.floorSvg.querySelectorAll(".room-node").forEach((marker) => {
    marker.classList.toggle("is-selected", marker.dataset.roomId === roomId);
  });

  elements.roomDetailFloor.textContent = `${roomResult.floor.label} · ${state.building.name}`;
  elements.roomDetailNumber.textContent = roomResult.number;
  elements.roomDetailName.textContent = getRoomName(roomResult);
  elements.roomDetail.hidden = false;
  updateRoomMessageButton();
  elements.roomDetail.style.animation = "none";
  void elements.roomDetail.offsetWidth;
  elements.roomDetail.style.animation = "";

  closeSearchResults();
  updateUrl();

  if (options.fromSearch) {
    window.setTimeout(() => {
      const marker = elements.floorSvg.querySelector(`[data-room-id="${CSS.escape(roomId)}"]`);
      marker?.focus({ preventScroll: true });
      marker?.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "center" });
    }, 260);
  }
}

function clearRoomSelection() {
  state.selectedRoomId = null;
  elements.roomDetail.hidden = true;
  updateRoomMessageButton();
  elements.floorSvg.querySelectorAll(".room-node.is-selected").forEach((marker) => {
    marker.classList.remove("is-selected");
  });
}

function getSearchTerms(query) {
  const normalized = normalize(query);
  if (!normalized) return [];

  const terms = new Set([normalized]);
  synonymGroups.forEach((group) => {
    const normalizedGroup = group.map(normalize);
    if (normalizedGroup.some((term) => normalized.includes(term))) {
      normalizedGroup.forEach((term) => terms.add(term));
    }
  });

  normalized.split(/(?=[\u4e00-\u9fa5])/).forEach((part) => {
    if (part.length >= 2) terms.add(part);
  });

  return [...terms].filter(Boolean);
}

function scoreRoom(room, rawQuery) {
  const query = normalize(rawQuery);
  if (!query) return 0;

  const number = normalize(room.number);
  const name = normalize(room.name || "");
  const floor = normalize(room.floor.label);
  const terms = getSearchTerms(rawQuery);

  let score = 0;
  if (number === query) score += 1200;
  if (number.startsWith(query)) score += 520;
  if (number.includes(query)) score += 360;
  if (name === query) score += 900;
  if (name.includes(query)) score += 460;
  if (floor === query) score += 240;

  terms.forEach((term) => {
    if (number.includes(term)) score += 140;
    if (name.includes(term)) score += 105;
    if (room.searchable.includes(term)) score += 35;
  });

  if (room.name) score += 12;
  return score;
}

function renderSearchResults(query) {
  const trimmed = query.trim();
  state.activeSearchIndex = -1;

  if (!trimmed) {
    closeSearchResults();
    return;
  }

  const matches = state.searchIndex
    .map((room) => ({ room, score: scoreRoom(room, trimmed) }))
    .filter((result) => result.score > 0)
    .sort((a, b) => b.score - a.score || Number(a.room.number) - Number(b.room.number))
    .slice(0, 7)
    .map((result) => result.room);

  elements.searchResults.replaceChildren();

  if (!matches.length) {
    const empty = createElement(
      "div",
      "search-empty",
      "没有找到匹配地点。可以尝试房间号、楼栋名或更短的关键词。"
    );
    elements.searchResults.append(empty);
  } else {
    matches.forEach((room, index) => {
      const result = elements.searchResultTemplate.content.firstElementChild.cloneNode(true);
      result.dataset.roomId = room.id;
      result.style.animationDelay = `${Math.min(index * 25, 150)}ms`;
      result.querySelector(".search-result__number").textContent = room.number;
      result.querySelector(".search-result__copy strong").textContent = getRoomName(room);
      result.querySelector(
        ".search-result__copy small"
      ).textContent = `${state.building.name} · ${room.floor.label}`;
      result.addEventListener("click", () => {
        selectRoom(room.id, { fromSearch: true });
      });
      elements.searchResults.append(result);
    });
  }

  elements.searchResults.classList.add("is-open");
  elements.searchInput.setAttribute("aria-expanded", "true");
}

function setActiveSearchResult(resultButtons) {
  resultButtons.forEach((button, index) => {
    button.classList.toggle("is-active", index === state.activeSearchIndex);
  });
  resultButtons[state.activeSearchIndex]?.scrollIntoView({ block: "nearest" });
}

function closeSearchResults() {
  elements.searchResults.classList.remove("is-open");
  elements.searchInput.setAttribute("aria-expanded", "false");
  state.activeSearchIndex = -1;
}

function clearSearch() {
  elements.searchInput.value = "";
  elements.searchResults.replaceChildren();
  closeSearchResults();
}

function showToast(message) {
  window.clearTimeout(state.toastTimer);
  elements.toast.textContent = message;
  elements.toast.classList.add("is-visible");
  state.toastTimer = window.setTimeout(() => {
    elements.toast.classList.remove("is-visible");
  }, 2300);
}

function updateUrl() {
  const url = new URL(window.location.href);
  url.search = "";

  if (state.view === "building") {
    url.searchParams.set("building", state.building.id);
    url.searchParams.set("floor", String(state.currentFloor));
    if (state.selectedRoomId) {
      url.searchParams.set("room", state.selectedRoomId);
    }
  }

  window.history.replaceState({}, "", url);
}

function applyDeepLink() {
  const params = new URLSearchParams(window.location.search);
  const building = params.get("building");
  const floor = Number(params.get("floor"));
  const room = params.get("room");

  if (building !== state.building.id) return;

  const targetFloor = Number.isFinite(floor) ? floor : state.building.floors[0].level;
  enterBuilding({
    floor: getFloor(targetFloor) ? targetFloor : state.building.floors[0].level,
    roomId: room
  });
}

async function bootstrap() {
  try {
    await loadData();
    await initializePage();
  } catch (error) {
    console.error(error);
    elements.contextTitle.textContent = "页面数据加载失败";
    elements.contextDescription.textContent =
      "请双击 start.bat 启动本地服务器，不要直接双击 index.html 打开页面。";
    showToast("请通过 start.bat 启动演示");
  }
}

initializeMessageFeature();
bootstrap();
