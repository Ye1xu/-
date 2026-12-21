const MESSAGE_CLIENT_STORAGE_KEY = "campus-wayfinding-client-v1";
const MESSAGE_CATEGORY_VALUES = ["通行提醒", "开放时间", "找路经验", "校园生活"];

const messageElements = {
  mapCard: document.querySelector("#mapCard"),
  campusLayer: document.querySelector("#campusMessageLayer"),
  floorLayer: document.querySelector("#floorMessageLayer"),
  action: document.querySelector("#messageAction"),
  actionText: document.querySelector("#messageActionText"),
  pickBanner: document.querySelector("#messagePickBanner"),
  pickHint: document.querySelector("#messagePickHint"),
  cancelPick: document.querySelector("#cancelMessagePick"),
  roomButton: document.querySelector("#roomMessageButton"),
  roomButtonText: document.querySelector("#roomMessageButtonText"),
  scrim: document.querySelector("#messageScrim"),
  drawer: document.querySelector("#messageDrawer"),
  closeDrawer: document.querySelector("#closeMessageDrawer"),
  drawerKicker: document.querySelector("#messageDrawerKicker"),
  drawerTitle: document.querySelector("#messageDrawerTitle"),
  listView: document.querySelector("#messageListView"),
  listSummary: document.querySelector("#messageListSummary"),
  list: document.querySelector("#messageList"),
  addAnother: document.querySelector("#messageAddAnother"),
  form: document.querySelector("#messageForm"),
  composeLocation: document.querySelector("#messageComposeLocation"),
  content: document.querySelector("#messageContent"),
  characterCount: document.querySelector("#messageCharacterCount"),
  expiry: document.querySelector("#messageExpiry"),
  formError: document.querySelector("#messageFormError"),
  cancelCompose: document.querySelector("#cancelMessageCompose"),
  submit: document.querySelector("#submitMessage")
};

const messageState = {
  clientId: "",
  messages: [],
  buildingCounts: {},
  requestId: 0,
  viewKey: "",
  pickMode: false,
  drawerMode: null,
  activeIds: [],
  listDraft: null,
  draft: null,
  submitting: false,
  refreshing: false,
  lastRefreshAt: 0,
  lastFocus: null
};

function createMessageClientId() {
  try {
    const existing = window.localStorage.getItem(MESSAGE_CLIENT_STORAGE_KEY);
    if (existing && /^[A-Za-z0-9_-]{16,80}$/.test(existing)) return existing;
  } catch (error) {
    console.warn("无法读取本地访客标识", error);
  }

  const bytes = new Uint8Array(18);
  if (window.crypto?.getRandomValues) {
    window.crypto.getRandomValues(bytes);
  } else {
    for (let index = 0; index < bytes.length; index += 1) {
      bytes[index] = Math.floor(Math.random() * 256);
    }
  }
  const generated = `visitor_${Array.from(bytes, (value) => value.toString(16).padStart(2, "0")).join("")}`;
  try {
    window.localStorage.setItem(MESSAGE_CLIENT_STORAGE_KEY, generated);
  } catch (error) {
    console.warn("无法保存本地访客标识", error);
  }
  return generated;
}

async function messageRequest(url, options = {}) {
  const headers = { Accept: "application/json" };
  if (messageState.clientId) headers["X-Client-Id"] = messageState.clientId;

  const requestOptions = {
    method: options.method || "GET",
    headers,
    cache: "no-store"
  };
  if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
    requestOptions.body = JSON.stringify(options.body);
  }

  let response;
  try {
    response = await fetch(url, requestOptions);
  } catch (error) {
    const networkError = new Error("无法连接留言服务，请确认通过 start.bat 启动演示");
    networkError.cause = error;
    throw networkError;
  }

  let payload = null;
  try {
    payload = await response.json();
  } catch (error) {
    payload = null;
  }
  if (!response.ok) {
    const requestError = new Error(payload?.error || "留言服务暂时无法处理请求");
    requestError.status = response.status;
    throw requestError;
  }
  return payload;
}

function currentMessageViewKey() {
  if (state.view === "building") {
    return `floor:${state.building.id}:${state.currentFloor}`;
  }
  return "campus";
}

function messagesBelongToCurrentView() {
  return messageState.viewKey === currentMessageViewKey();
}

async function loadMessagesForView(options = {}) {
  const silent = options.silent === true;
  const requestId = ++messageState.requestId;
  const view = state.view;
  const floorLevel = state.currentFloor;
  const key = currentMessageViewKey();
  const endpoint = new URL("./api/messages", window.location.href);
  endpoint.search = "";

  if (view === "campus") {
    endpoint.searchParams.set("scope", "campus");
  } else {
    endpoint.searchParams.set("scope", "floor");
    endpoint.searchParams.set("building", state.building.id);
    endpoint.searchParams.set("floor", String(floorLevel));
  }

  try {
    const payload = await messageRequest(endpoint);
    if (requestId !== messageState.requestId) return;
    if (state.view !== view) return;
    if (view === "building" && state.currentFloor !== floorLevel) return;

    messageState.messages = Array.isArray(payload?.items) ? payload.items : [];
    messageState.buildingCounts = payload?.buildingCounts || {};
    messageState.viewKey = key;
    messageState.lastRefreshAt = Date.now();
    renderMessageMarkers();
    updateMessageFloorBadges();
    updateFloorGuideMessageCount();
    updateRoomMessageButton();
    if (messageState.drawerMode === "browse" && !messageElements.drawer.hidden) {
      renderMessageList();
    }
  } catch (error) {
    console.error(error);
    if (!silent && requestId === messageState.requestId) {
      showToast("留言加载失败，请稍后重试");
    }
  }
}

async function refreshMessagesSilently() {
  if (
    document.hidden ||
    messageState.refreshing ||
    messageState.submitting ||
    state.switchingFloor ||
    Date.now() - messageState.lastRefreshAt < 3000
  ) {
    return;
  }
  messageState.refreshing = true;
  try {
    await loadMessagesForView({ silent: true });
  } finally {
    messageState.refreshing = false;
  }
}

function createMessagePinIcon() {
  const icon = createSvgElement("svg", {
    viewBox: "0 0 24 24",
    "aria-hidden": "true"
  });
  icon.append(
    createSvgElement("path", {
      d: "M5 6.5h14v9H10l-4.5 3v-3H5z"
    })
  );
  return icon;
}

function createMessagePinButton({ x, y, ids, count, summary = false, label, delay = 0 }) {
  const button = createElement(
    "button",
    `map-message-pin${summary ? " map-message-pin--summary" : count > 1 ? " map-message-pin--cluster" : ""}`
  );
  button.type = "button";
  button.dataset.x = String(x);
  button.dataset.y = String(y);
  if (ids?.length) button.dataset.messageIds = ids.join(" ");
  button.style.left = `${x * 100}%`;
  button.style.top = `${y * 100}%`;
  button.style.setProperty("--delay", `${delay}ms`);
  button.setAttribute("aria-label", label);
  button.append(createMessagePinIcon());
  if (summary || count > 1) {
    button.append(createElement("span", "map-message-pin__count", String(count)));
  }
  return button;
}

function clusterMessages(items, thresholds) {
  const clusters = [];
  items.forEach((item) => {
    const nearby = clusters.find((cluster) => {
      const dx = (item.x - cluster.x) / thresholds.x;
      const dy = (item.y - cluster.y) / thresholds.y;
      return dx * dx + dy * dy <= 1;
    });
    if (!nearby) {
      clusters.push({ x: item.x, y: item.y, items: [item] });
      return;
    }
    nearby.items.push(item);
    const count = nearby.items.length;
    nearby.x = nearby.x + (item.x - nearby.x) / count;
    nearby.y = nearby.y + (item.y - nearby.y) / count;
  });
  return clusters;
}

function renderMessageMarkers() {
  messageElements.campusLayer.replaceChildren();
  messageElements.floorLayer.replaceChildren();
  if (!messagesBelongToCurrentView()) return;

  if (state.view === "campus") {
    const thresholds = { x: 0.045, y: 0.06 };
    const clusters = clusterMessages(messageState.messages, thresholds);
    clusters.forEach((cluster, index) => {
      const ids = cluster.items.map((item) => item.id);
      const label =
        ids.length === 1
          ? `查看留言：${cluster.items[0].content.slice(0, 24)}`
          : `${ids.length} 条留言，点击查看`;
      const pin = createMessagePinButton({
        x: cluster.x,
        y: cluster.y,
        ids,
        count: ids.length,
        label,
        delay: Math.min(index * 35, 210)
      });
      pin.addEventListener("click", () => openMessageList(ids));
      messageElements.campusLayer.append(pin);
    });

    const map = state.campus.map;
    const buildingCounts = messageState.buildingCounts;
    map.buildings.forEach((building) => {
      const summary = buildingCounts[building.id];
      if (!summary?.total) return;
      const x = (building.x + building.w * 0.88) / map.width;
      const y = (building.y + building.h * 0.06) / map.height;
      const pin = createMessagePinButton({
        x,
        y,
        count: summary.total,
        summary: true,
        label: `${building.name}有 ${summary.total} 条留言，点击进入查看`
      });
      pin.addEventListener("click", () => {
        const floorsWithMessages = Object.entries(summary.floors || {})
          .filter(([, count]) => count > 0)
          .map(([level]) => Number(level))
          .filter((level) => getFloor(level))
          .sort((a, b) => a - b);
        enterBuilding({ floor: floorsWithMessages[0] ?? state.currentFloor });
      });
      messageElements.campusLayer.append(pin);
    });
  } else {
    const thresholds = { x: 0.03, y: 0.045 };
    const clusters = clusterMessages(messageState.messages, thresholds);
    clusters.forEach((cluster, index) => {
      const ids = cluster.items.map((item) => item.id);
      const label =
        ids.length === 1
          ? `查看留言：${cluster.items[0].content.slice(0, 24)}`
          : `${ids.length} 条留言，点击查看`;
      const pin = createMessagePinButton({
        x: cluster.x,
        y: cluster.y,
        ids,
        count: ids.length,
        label,
        delay: Math.min(index * 35, 210)
      });
      pin.addEventListener("click", () => openMessageList(ids));
      messageElements.floorLayer.append(pin);
    });
  }

  updateMessagePinPositions();
}

function updateMessagePinPositions() {
  const isCampus = state.view === "campus";
  const svg = isCampus ? elements.campusSvg : elements.floorSvg;
  const layer = isCampus ? messageElements.campusLayer : messageElements.floorLayer;
  const controller = mapControllers.get(svg);
  const viewBox = svg.viewBox?.baseVal;
  if (!controller || !viewBox?.width || !viewBox?.height) return;
  layer.classList.toggle("is-zoomed", controller.scale > 1.01);

  layer.querySelectorAll(".map-message-pin").forEach((pin) => {
    const x = Number(pin.dataset.x);
    const y = Number(pin.dataset.y);
    const left = (x * controller.scale + controller.x / viewBox.width) * 100;
    const top = (y * controller.scale + controller.y / viewBox.height) * 100;
    pin.style.left = `${left}%`;
    pin.style.top = `${top}%`;
  });
}

function updateMessageFloorBadges() {
  const buildingCounts = messageState.buildingCounts[state.building?.id]?.floors || {};
  elements.floorSwitcher.querySelectorAll(".floor-button").forEach((button) => {
    button.querySelector(".floor-button__message-count")?.remove();
    const count = Number(buildingCounts[button.dataset.floor] || 0);
    if (!count) return;
    const badge = createElement("span", "floor-button__message-count", count > 99 ? "99+" : String(count));
    badge.setAttribute("aria-label", `${count} 条留言`);
    button.append(badge);
  });
}

function updateFloorGuideMessageCount() {
  if (state.view !== "building") return;
  const floor = getFloor(state.currentFloor);
  if (!floor) return;
  const messageCount = messagesBelongToCurrentView() ? messageState.messages.length : 0;
  elements.floorGuideText.textContent =
    messageCount > 0
      ? `${floor.label} 共 ${floor.rooms.length} 个房间点位 · ${messageCount} 条留言`
      : `${floor.label} 共 ${floor.rooms.length} 个房间点位`;
}

function updateRoomMessageButton() {
  if (!messageElements.roomButton) return;
  if (!state.selectedRoomId || state.view !== "building") {
    messageElements.roomButtonText.textContent = "给这个房间留言";
    return;
  }
  const count = messagesBelongToCurrentView()
    ? messageState.messages.filter((item) => item.roomId === state.selectedRoomId).length
    : 0;
  messageElements.roomButtonText.textContent = count > 0 ? `查看 ${count} 条留言` : "给这个房间留言";
  messageElements.roomButton.setAttribute(
    "aria-label",
    count > 0 ? `查看这个房间的 ${count} 条留言` : "给这个房间留言"
  );
}

function resetMessagePinSelection() {
  document.querySelectorAll(".map-message-pin.is-active").forEach((pin) => {
    pin.classList.remove("is-active");
  });
}

function highlightMessagePins(ids) {
  resetMessagePinSelection();
  const selector = ids
    .map((id) => `.map-message-pin[data-message-ids~="${CSS.escape(id)}"]`)
    .join(",");
  if (!selector) return;
  document.querySelectorAll(selector).forEach((pin) => pin.classList.add("is-active"));
}

function startMessagePickMode() {
  closeMessageDrawer({ restoreFocus: false });
  messageState.pickMode = true;
  messageElements.mapCard.classList.add("is-picking");
  messageElements.action.classList.add("is-active");
  messageElements.action.setAttribute("aria-pressed", "true");
  messageElements.actionText.textContent = "取消选点";
  messageElements.pickBanner.hidden = false;
  messageElements.pickHint.textContent =
    state.view === "campus"
      ? "轻点校园地图选择留言位置"
      : `轻点${getFloor(state.currentFloor)?.label || ""}平面图，点房间可直接关联房号`;
}

function exitMessagePickMode() {
  if (!messageState.pickMode) return;
  messageState.pickMode = false;
  messageElements.mapCard.classList.remove("is-picking");
  messageElements.action.classList.remove("is-active");
  messageElements.action.setAttribute("aria-pressed", "false");
  messageElements.actionText.textContent = "写留言";
  messageElements.pickBanner.hidden = true;
}

function toggleMessagePickMode() {
  if (messageState.pickMode) {
    exitMessagePickMode();
  } else {
    startMessagePickMode();
  }
}

function mapEventToNormalizedPoint(svg, event) {
  const rect = svg.getBoundingClientRect();
  const controller = mapControllers.get(svg);
  const viewBox = svg.viewBox.baseVal;
  const scale = controller?.scale || 1;
  const offsetX = controller ? controller.x / viewBox.width : 0;
  const offsetY = controller ? controller.y / viewBox.height : 0;
  const viewportX = (event.clientX - rect.left) / rect.width;
  const viewportY = (event.clientY - rect.top) / rect.height;
  return {
    x: Math.min(1, Math.max(0, (viewportX - offsetX) / scale)),
    y: Math.min(1, Math.max(0, (viewportY - offsetY) / scale))
  };
}

function handleMapMessagePick(event) {
  if (!messageState.pickMode) return;
  const svg = state.view === "campus" ? elements.campusSvg : elements.floorSvg;
  if (event.currentTarget !== svg) return;
  if (mapControllers.get(svg)?.moved) return;
  if (event.button !== undefined && event.button !== 0) return;

  event.preventDefault();
  event.stopImmediatePropagation();

  if (state.view === "building") {
    const roomNode = event.target.closest?.(".room-node");
    if (roomNode?.dataset.roomId) {
      openMessageComposerForRoom(roomNode.dataset.roomId);
      return;
    }
  }

  const point = mapEventToNormalizedPoint(svg, event);
  const draft =
    state.view === "campus"
      ? {
          scope: "campus",
          x: point.x,
          y: point.y,
          displayLabel: "校园地图 · 选点"
        }
      : {
          scope: "floor",
          buildingId: state.building.id,
          floor: state.currentFloor,
          x: point.x,
          y: point.y,
          displayLabel: `${state.building.name} · ${getFloor(state.currentFloor).label} · 地图选点`
        };
  openMessageComposer(draft);
}

function draftForRoom(roomId) {
  const room = state.searchIndex.find((item) => item.id === roomId);
  if (!room) return null;
  const floor = getFloor(room.floor.level);
  const positioned = floor?.roomLayout?.find((item) => item.number === room.number);
  return {
    scope: "floor",
    buildingId: state.building.id,
    floor: room.floor.level,
    roomId: room.id,
    x: Math.min(1, Math.max(0, (positioned?.x ?? room.x) / 100)),
    y: Math.min(1, Math.max(0, (positioned?.y ?? room.y) / 100)),
    displayLabel: `${state.building.name} · ${room.floor.label} · ${room.number} ${getRoomName(room)}`
  };
}

function openMessageComposerForRoom(roomId) {
  const draft = draftForRoom(roomId);
  if (draft) openMessageComposer(draft);
}

function draftFromMessages(items) {
  if (!items.length) return null;
  const sameRoom = items.every((item) => item.scope === "floor" && item.roomId && item.roomId === items[0].roomId);
  if (sameRoom) return draftForRoom(items[0].roomId);

  const x = items.reduce((sum, item) => sum + item.x, 0) / items.length;
  const y = items.reduce((sum, item) => sum + item.y, 0) / items.length;
  const first = items[0];
  if (first.scope === "campus") {
    return {
      scope: "campus",
      x,
      y,
      displayLabel: "校园地图 · 选点"
    };
  }
  return {
    scope: "floor",
    buildingId: first.buildingId,
    floor: first.floor,
    x,
    y,
    displayLabel: `${state.building.name} · ${getFloor(first.floor)?.label || `${first.floor}F`} · 地图选点`
  };
}

function resetMessageForm() {
  messageElements.form.reset();
  const defaultCategory = messageElements.form.querySelector('input[name="messageCategory"][value="找路经验"]');
  if (defaultCategory) defaultCategory.checked = true;
  messageElements.characterCount.textContent = "0 / 80";
  messageElements.formError.hidden = true;
  messageElements.formError.textContent = "";
  messageElements.submit.disabled = false;
  messageElements.submit.textContent = "发布留言";
  messageElements.cancelCompose.disabled = false;
}

function showMessageFormError(message) {
  messageElements.formError.textContent = message;
  messageElements.formError.hidden = false;
}

function showMessageDrawer(mode) {
  messageState.drawerMode = mode;
  if (messageElements.drawer.hidden) {
    messageState.lastFocus = document.activeElement;
    messageElements.drawer.style.animation = "none";
    void messageElements.drawer.offsetWidth;
    messageElements.drawer.style.animation = "";
  }
  messageElements.scrim.hidden = false;
  messageElements.drawer.hidden = false;
  document.body.classList.add("is-message-open");
}

function openMessageComposer(draft) {
  if (!draft) return;
  exitMessagePickMode();
  messageState.draft = draft;
  resetMessageForm();
  messageElements.drawerKicker.textContent = "写下留言";
  messageElements.drawerTitle.textContent = "给后来的人留句话";
  messageElements.composeLocation.textContent = draft.displayLabel;
  messageElements.listView.hidden = true;
  messageElements.form.hidden = false;
  showMessageDrawer("compose");
  window.setTimeout(() => messageElements.content.focus({ preventScroll: true }), 80);
}

function formatMessageTime(value) {
  const timestamp = new Date(value).getTime();
  if (!Number.isFinite(timestamp)) return "";
  const seconds = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (seconds < 60) return "刚刚";
  if (seconds < 3600) return `${Math.floor(seconds / 60)} 分钟前`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)} 小时前`;
  if (seconds < 86400 * 7) return `${Math.floor(seconds / 86400)} 天前`;
  const date = new Date(timestamp);
  return `${date.getMonth() + 1} 月 ${date.getDate()} 日`;
}

function formatMessageExpiry(value) {
  if (!value) return "";
  const remaining = new Date(value).getTime() - Date.now();
  if (!Number.isFinite(remaining) || remaining <= 0) return "已过期";
  if (remaining < 86400000) return `${Math.max(1, Math.ceil(remaining / 3600000))} 小时内有效`;
  return `${Math.ceil(remaining / 86400000)} 天内有效`;
}

function messageDrawerTitleFor(items) {
  const first = items[0];
  if (!first) return "地点留言";
  if (items.length > 1) {
    const sameLocation = items.every((item) => item.locationLabel === first.locationLabel);
    return sameLocation ? `${first.locationLabel} 的留言` : `${first.locationLabel} 附近`;
  }
  return first.locationLabel;
}

function messageDrawerKickerFor(items) {
  const first = items[0];
  if (!first) return "地点留言";
  if (first.scope === "campus") return "校园地图留言";
  const floor = getFloor(first.floor);
  return `${state.building.name} · ${floor?.label || `${first.floor}F`} 留言`;
}

async function markMessageHelpful(item) {
  if (item.isHelpful) return;
  const endpoint = new URL(`./api/messages/${item.id}/helpful`, window.location.href);
  try {
    const result = await messageRequest(endpoint, { method: "POST" });
    item.helpfulCount = result.helpfulCount;
    item.isHelpful = true;
    renderMessageList();
  } catch (error) {
    console.error(error);
    showToast(error.message);
  }
}

async function deleteOwnMessage(item) {
  if (!item.isOwner) return;
  const confirmed = window.confirm("确定删除这条留言吗？删除后其他访客将无法看到。");
  if (!confirmed) return;
  const endpoint = new URL(`./api/messages/${item.id}`, window.location.href);
  try {
    await messageRequest(endpoint, { method: "DELETE" });
    messageState.messages = messageState.messages.filter((message) => message.id !== item.id);
    messageState.activeIds = messageState.activeIds.filter((id) => id !== item.id);

    const building = state.building?.id;
    if (item.buildingId && messageState.buildingCounts[item.buildingId]) {
      const summary = messageState.buildingCounts[item.buildingId];
      summary.total = Math.max(0, summary.total - 1);
      const floorKey = String(item.floor);
      summary.floors[floorKey] = Math.max(0, (summary.floors[floorKey] || 0) - 1);
      if (!summary.floors[floorKey]) delete summary.floors[floorKey];
      if (!summary.total) delete messageState.buildingCounts[building];
    }

    renderMessageMarkers();
    updateMessageFloorBadges();
    updateFloorGuideMessageCount();
    updateRoomMessageButton();
    showToast("留言已删除");
    renderMessageList();
  } catch (error) {
    console.error(error);
    showToast(error.message);
  }
}

function createMessageCard(item) {
  const card = createElement("article", "message-card");
  card.dataset.messageId = item.id;

  const meta = createElement("div", "message-card__meta");
  const tag = createElement("span", "message-tag", item.category);
  tag.dataset.category = item.category;
  meta.append(tag, createElement("span", "message-card__author", item.nickname));
  if (messageState.activeIds.length > 1) {
    meta.append(createElement("span", "message-card__location", item.locationLabel));
  }

  const content = createElement("p", "message-card__text", item.content);
  const footer = createElement("div", "message-card__footer");
  const expiry = formatMessageExpiry(item.expiresAt);
  const timeText = `${formatMessageTime(item.createdAt)}${expiry ? ` · ${expiry}` : ""}`;
  footer.append(createElement("span", "message-card__time", timeText));

  const helpful = createElement(
    "button",
    `message-helpful${item.isHelpful ? " is-active" : ""}`,
    item.isHelpful
      ? `已觉得有用 · ${item.helpfulCount}`
      : `有用${item.helpfulCount ? ` · ${item.helpfulCount}` : ""}`
  );
  helpful.type = "button";
  helpful.disabled = item.isHelpful;
  helpful.setAttribute("aria-pressed", String(Boolean(item.isHelpful)));
  helpful.addEventListener("click", () => markMessageHelpful(item));
  footer.append(helpful);

  if (item.isOwner) {
    const remove = createElement("button", "message-delete", "删除");
    remove.type = "button";
    remove.setAttribute("aria-label", "删除我发布的这条留言");
    remove.addEventListener("click", () => deleteOwnMessage(item));
    footer.append(remove);
  }

  card.append(meta, content, footer);
  return card;
}

function renderMessageList() {
  const items = messageState.activeIds
    .map((id) => messageState.messages.find((item) => item.id === id))
    .filter(Boolean);
  if (!items.length) {
    closeMessageDrawer();
    return;
  }

  messageElements.drawerKicker.textContent = messageDrawerKickerFor(items);
  messageElements.drawerTitle.textContent = messageDrawerTitleFor(items);
  messageElements.listSummary.textContent = `${items.length} 条留言 · 按最新发布排序`;
  messageElements.list.replaceChildren(...items.map(createMessageCard));
  messageElements.addAnother.hidden = false;
  messageState.listDraft = draftFromMessages(items);
  highlightMessagePins(items.map((item) => item.id));
}

function openMessageList(ids) {
  const validIds = ids.filter((id) => messageState.messages.some((item) => item.id === id));
  if (!validIds.length) {
    showToast("这条留言已不存在");
    return;
  }
  exitMessagePickMode();
  messageState.activeIds = validIds;
  messageElements.listView.hidden = false;
  messageElements.form.hidden = true;
  renderMessageList();
  showMessageDrawer("browse");
  window.setTimeout(() => messageElements.closeDrawer.focus({ preventScroll: true }), 60);
}

function closeMessageDrawer(options = {}) {
  if (messageState.submitting) return;
  if (messageElements.drawer.hidden && messageElements.scrim.hidden) return;
  messageElements.drawer.hidden = true;
  messageElements.scrim.hidden = true;
  document.body.classList.remove("is-message-open");
  messageState.drawerMode = null;
  messageState.activeIds = [];
  messageState.listDraft = null;
  messageState.draft = null;
  resetMessageForm();
  resetMessagePinSelection();
  if (options.restoreFocus !== false && messageState.lastFocus?.focus) {
    messageState.lastFocus.focus({ preventScroll: true });
  }
  messageState.lastFocus = null;
}

function leaveMessageMode() {
  exitMessagePickMode();
  closeMessageDrawer({ restoreFocus: false });
}

function incrementLocalBuildingCount(item) {
  if (!item.buildingId) return;
  const counts = messageState.buildingCounts;
  const summary = counts[item.buildingId] || { total: 0, floors: {} };
  summary.total += 1;
  const floorKey = String(item.floor);
  summary.floors[floorKey] = (summary.floors[floorKey] || 0) + 1;
  counts[item.buildingId] = summary;
}

async function submitMessage(event) {
  event.preventDefault();
  if (messageState.submitting || !messageState.draft) return;

  const content = messageElements.content.value.trim();
  const categoryInput = messageElements.form.querySelector('input[name="messageCategory"]:checked');
  const category = categoryInput?.value;
  if (!content) {
    showMessageFormError("请输入留言内容");
    messageElements.content.focus();
    return;
  }
  if (Array.from(content).length > 80) {
    showMessageFormError("留言最多 80 个字");
    messageElements.content.focus();
    return;
  }
  if (!MESSAGE_CATEGORY_VALUES.includes(category)) {
    showMessageFormError("请选择留言类型");
    return;
  }

  const expiryValue = messageElements.expiry.value;
  const payload = {
    ...messageState.draft,
    category,
    content,
    expiresInDays: expiryValue ? Number(expiryValue) : null
  };
  delete payload.displayLabel;

  messageState.submitting = true;
  messageElements.submit.disabled = true;
  messageElements.cancelCompose.disabled = true;
  messageElements.submit.textContent = "发布中…";
  messageElements.formError.hidden = true;

  try {
    const endpoint = new URL("./api/messages", window.location.href);
    const created = await messageRequest(endpoint, { method: "POST", body: payload });
    messageState.messages = [created, ...messageState.messages.filter((item) => item.id !== created.id)];
    incrementLocalBuildingCount(created);
    messageState.submitting = false;
    resetMessageForm();
    renderMessageMarkers();
    updateMessageFloorBadges();
    updateFloorGuideMessageCount();
    updateRoomMessageButton();
    showToast("留言已发布，所有访客都能看到");
    openMessageList([created.id]);
  } catch (error) {
    console.error(error);
    messageState.submitting = false;
    messageElements.submit.disabled = false;
    messageElements.cancelCompose.disabled = false;
    messageElements.submit.textContent = "发布留言";
    showMessageFormError(error.message);
  }
}

function handleRoomMessageButton() {
  if (!state.selectedRoomId || state.view !== "building") return;
  const ids = messagesBelongToCurrentView()
    ? messageState.messages.filter((item) => item.roomId === state.selectedRoomId).map((item) => item.id)
    : [];
  if (ids.length) {
    openMessageList(ids);
  } else {
    openMessageComposerForRoom(state.selectedRoomId);
  }
}

function initializeMessageFeature() {
  messageState.clientId = createMessageClientId();

  elements.campusSvg.addEventListener("click", handleMapMessagePick, true);
  elements.floorSvg.addEventListener("click", handleMapMessagePick, true);
  elements.campusSvg.addEventListener("mapviewchange", updateMessagePinPositions);
  elements.floorSvg.addEventListener("mapviewchange", updateMessagePinPositions);

  messageElements.action.addEventListener("click", toggleMessagePickMode);
  messageElements.cancelPick.addEventListener("click", exitMessagePickMode);
  messageElements.roomButton.addEventListener("click", handleRoomMessageButton);
  messageElements.scrim.addEventListener("click", () => closeMessageDrawer());
  messageElements.closeDrawer.addEventListener("click", () => closeMessageDrawer());
  messageElements.cancelCompose.addEventListener("click", () => closeMessageDrawer());
  messageElements.addAnother.addEventListener("click", () => {
    if (messageState.listDraft) openMessageComposer(messageState.listDraft);
  });
  messageElements.content.addEventListener("input", () => {
    const length = Array.from(messageElements.content.value).length;
    messageElements.characterCount.textContent = `${length} / 80`;
    if (!messageElements.formError.hidden) messageElements.formError.hidden = true;
  });
  messageElements.form.addEventListener("submit", submitMessage);

  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    if (messageState.drawerMode) {
      event.preventDefault();
      closeMessageDrawer();
    } else if (messageState.pickMode) {
      event.preventDefault();
      exitMessagePickMode();
    }
  });

  window.setInterval(refreshMessagesSilently, 15000);
  window.addEventListener("focus", refreshMessagesSilently);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) refreshMessagesSilently();
  });
}

