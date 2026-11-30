const PRODUCT_CONFIG = window.PRIMEQK_CLIENT_CONFIG;

if (!PRODUCT_CONFIG) {
  throw new Error("product-config.js must be loaded before the shared client");
}

const roomGroupOrder = PRODUCT_CONFIG.roomGroupOrder || Object.keys(PRODUCT_CONFIG.roomGroups || {});
if (roomGroupOrder.length < 1 || roomGroupOrder.length > 3) {
  throw new Error("the shared lobby requires one to three room groups");
}

const CONFIG = {
  ...PRODUCT_CONFIG,
  wsUrl: new URLSearchParams(location.search).get("ws") || PRODUCT_CONFIG.wsUrl,
  features: {
    assist: false,
    registration: false,
    hnpChallenge: false,
    campaign: false,
    largestPrimeShare: false,
    globalChat: false,
    tournament: false,
    recruitment: false,
    practiceAuth: false,
    turnAlternation: false,
    ...(PRODUCT_CONFIG.features || {}),
  },
  roomGroupOrder,
};

const CARD_DESIGN_KEY = "prime-daifugo-card-design";
const SOUND_SETTING_KEY = "prime-daifugo-" + CONFIG.productKey + "-sound-enabled";
const TOURNAMENT_TOKEN_KEY = "prime-daifugo-" + CONFIG.productKey + "-tournament-tokens";
const PLAYER_PROFILE_KEY = "primeqk_player_profile_v1";
const LEGACY_ROOM_SESSION_TOKEN_KEY = "prime-daifugo-" + CONFIG.productKey + "-room-session-tokens";
const ROOM_SESSION_TOKEN_KEY = LEGACY_ROOM_SESSION_TOKEN_KEY + "-v2";
const PUBLISH_NAME_KEY = "prime-daifugo-" + CONFIG.productKey + "-publish-name";
const RECRUITMENT_OWNER_KEY = "prime-daifugo-" + CONFIG.productKey + "-recruitment-owner";
const PRACTICE_ACCESS_TOKEN_KEY = "prime-daifugo-" + CONFIG.productKey + "-practice-access-token";
const REGISTERED_CUSTOMIZATION_KEY = "prime-daifugo-" + CONFIG.productKey + "-registered-customizations-v1";
const CONNECTION_DIAGNOSTICS_KEY = "prime-daifugo-" + CONFIG.productKey + "-connection-diagnostics-v1";
const PLAYER_JOINED_SOUND_URL = CONFIG.playerJoinedSoundUrl || "./assets/sounds/player-joined.mp3";
let playerJoinedAudio = null;
let soundUnlockPromise = null;
const turnEffectAudios = new Map();
let turnSoundClock = null;

const state = {
  ws: null,
  connected: false,
  playerId: null,
  playerName: "",
  publishName: false,
  roomJoined: false,
  appMode: "setup",
  roomState: "waiting",
  selectedRoomGroupKey: CONFIG.defaultRoomGroupKey,
  selectedRoomKey: CONFIG.defaultRoomKey,
  selectedRoomsByGroup: Object.fromEntries(
    Object.entries(CONFIG.roomGroups).map(([groupKey, group]) => [groupKey, group.roomKeys[0]]),
  ),
  isWaiting: false,
  currentTurn: "",
  firstPlayerId: null,
  soundEnabled: readSoundPreference(),
  roomRosterInitialized: false,
  roomCounts: {},
  roomCountsLoaded: false,
  roomCountsTimer: null,
  reconnectTimer: null,
  reconnectSuppressed: false,
  connectionDiagnostics: readConnectionDiagnostics(),
  turnClockTimer: null,
  serverOffsetMs: 0,
  turnSeq: null,
  turnStartedAtMs: null,
  turnDeadlineAtMs: null,
  turnTimeLimitSeconds: null,
  turnTimeoutEnabled: false,
  recruitments: [],
  recruitmentMaxCount: 5,
  recruitmentSubmitPending: false,
  recruitmentOwnerToken: "",
  playingDisconnectGraceSeconds: 60,
  waitingDisconnectGraceSeconds: 60,
  roomRules: {},
  roomRuleDetails: {},
  specialRoomRules: [],
  specialRuleOwner: null,
  specialRuleChangeAllowed: false,
  roomCpuProfiles: {},
  roomHnpChallengeEnabled: {},
  roomRegisteredNumberLimits: {},
  roomTurnTimeLimits: {},
  tournaments: {},
  tournament: null,
  tournamentParticipantId: null,
  tournamentCountdownTimer: null,
  tournamentView: "list",
  tournamentOwnMatch: null,
  tournamentFinishedMatch: null,
  tournamentChatRunId: null,
  tournamentLobbyUnreadCount: 0,
  tournamentMatchUnreadCount: 0,
  tournamentObservedMatchId: null,
  tournamentObservedMatch: null,
  cpuChooserOpen: false,
  selectedCpuKey: "",
  players: [],
  currentRoomHasCpu: false,
  hnpChallengeEnabled: false,
  chatMode: "room",
  globalChatSubscribed: false,
  globalChatJoining: false,
  globalUnreadCount: 0,
  registeredPrimeValues: new Set(),
  registeredCompositeValues: new Set(),
  registeredCustomizations: readRegisteredCustomizations(),
  acceptedRegistrationByGroup: {},
  pendingRegistrationRequest: null,
  sampleOptions: [],
  deckCount: "-",
  fieldNumber: "",
  revolution: false,
  fieldCards: [],
  handCounts: [],
  flowPreviewCards: [],
  flowPreviewNumber: "",
  flowPreviewTimer: null,
  hand: [],
  selectedCards: [],
  jokerAssignedRanks: [],
  compositeMode: false,
  compositeTokens: [],
  compositeJokerAssign: [],
  lastAssistCandidates: [],
  remainingFinishExists: false,
  assistFilters: {
    target_scope: "all",
    limit_mode: "ten",
    order: "recommended",
    count_scope: "field",
    card_count: "1",
    face_mode: "letters",
  },
  pendingFlow: null,
  sampleLoadedForFlow: false,
  cpuRequestedForFlow: false,
  startRequestedForFlow: false,
  turnAlternationEnabled: false,
  turnAlternationFirst: "random",
  turnAlternationSeries: null,
  startGameRequest: null,
  startGameRequestActionPending: false,
  assistTimer: null,
  assistRequestVersion: 0,
  practiceAuthorized: !CONFIG.features.practiceAuth,
};

const el = {};

document.addEventListener("DOMContentLoaded", () => {
  bindElements();
  configureProductUi();
  initializeIdentityForm();
  bindEvents();
  initializeCardDesign();
  setRandomNameIfEmpty();
  initializeRecruitmentForm();
  initializePracticeAuth();
  initializeConnectionLifecycle();
  connect();
  state.turnClockTimer = window.setInterval(() => {
    renderTurnClock();
    renderStartGameRequest();
  }, 1000);
  if (CONFIG.features.tournament) {
    state.tournamentCountdownTimer = window.setInterval(renderTournamentCallCountdown, 1000);
  }
  renderAll();
});

function configureProductUi() {
  document.body.dataset.product = CONFIG.productKey;
  document.querySelectorAll("[data-feature]").forEach((element) => {
    const enabled = !!CONFIG.features[element.dataset.feature];
    element.classList.toggle("product-disabled", !enabled);
  });
}

function initializePracticeAuth() {
  if (!CONFIG.features.practiceAuth) return;
  const form = document.getElementById("practiceAuthForm");
  const input = document.getElementById("practiceAccessToken");
  if (!form || !input) return;
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const token = input.value.trim();
    if (!token) return;
    savePracticeAccessToken(token);
    authorizeCompositePractice(token);
    updatePracticeAuthUi("認証中…");
  });
  updatePracticeAuthUi("");
}

function readPracticeAccessToken() {
  try {
    return sessionStorage.getItem(PRACTICE_ACCESS_TOKEN_KEY) || "";
  } catch {
    return "";
  }
}

function savePracticeAccessToken(token) {
  try {
    sessionStorage.setItem(PRACTICE_ACCESS_TOKEN_KEY, token);
  } catch {}
}

function clearPracticeAccessToken() {
  try {
    sessionStorage.removeItem(PRACTICE_ACCESS_TOKEN_KEY);
  } catch {}
}

function authorizeCompositePractice(token) {
  send({ type: CONFIG.authMessageType || "authorize_composite_practice", access_token: token });
}

function updatePracticeAuthUi(message) {
  const gate = document.getElementById("practiceAuthGate");
  const status = document.getElementById("practiceAuthStatus");
  if (gate) gate.classList.toggle("hidden", state.practiceAuthorized);
  document.body.classList.toggle("practice-locked", !state.practiceAuthorized);
  const shell = document.querySelector(".app-shell");
  if (shell && CONFIG.features.practiceAuth) shell.inert = !state.practiceAuthorized;
  if (status) status.textContent = message;
}

function requestInitialLobbyState() {
  send({ type: "get_room_counts" });
  requestRecruitments();
  if (state.roomJoined || state.pendingFlow) {
    const resumeToken = roomResumeToken(currentRoomId());
    send({ type: "set_name", name: state.playerName });
    send({
      type: "join_room",
      room_id: currentRoomId(),
      automatic_reconnect: state.roomJoined,
      ...(resumeToken ? { resume_token: resumeToken } : {}),
    });
  }
}

function readPlayerProfile() {
  try {
    const profile = JSON.parse(localStorage.getItem(PLAYER_PROFILE_KEY) || "{}");
    return profile && typeof profile === "object" ? profile : {};
  } catch {
    return {};
  }
}

function savedMainName() {
  const name = readPlayerProfile().display_name;
  return typeof name === "string" ? name.trim().slice(0, 24) : "";
}

function saveMainName(name) {
  try {
    const profile = readPlayerProfile();
    profile.display_name = String(name || "").trim().slice(0, 24);
    localStorage.setItem(PLAYER_PROFILE_KEY, JSON.stringify(profile));
  } catch {
    log("error", "表示名をこのブラウザに保存できませんでした。");
  }
}

function initializeIdentityForm() {
  let preference = null;
  try {
    preference = localStorage.getItem(PUBLISH_NAME_KEY);
  } catch {}
  if (preference === null) {
    try {
      preference = sessionStorage.getItem(PUBLISH_NAME_KEY);
      if (preference === "true" || preference === "false") {
        localStorage.setItem(PUBLISH_NAME_KEY, preference);
      }
    } catch {}
  }
  try {
    // v1は端末内の全タブで共有されていたため、安全のため引き継がない。
    localStorage.removeItem(LEGACY_ROOM_SESSION_TOKEN_KEY);
  } catch {}
  state.publishName = preference === "true";
  el.publishNameToggle.checked = state.publishName;
  el.nameInput.value = savedMainName();
  state.playerName = el.nameInput.value;
  updateIdentityModeUi();
}

function persistCurrentName() {
  const name = el.nameInput.value.trim().slice(0, 24);
  el.nameInput.value = name;
  state.playerName = name;
  saveMainName(name);
}

function togglePublishName() {
  state.publishName = el.publishNameToggle.checked;
  try {
    localStorage.setItem(PUBLISH_NAME_KEY, String(state.publishName));
  } catch {
    try {
      sessionStorage.setItem(PUBLISH_NAME_KEY, String(state.publishName));
    } catch {}
  }
  updateIdentityModeUi();
  renderAll();
}

function updateIdentityModeUi() {
  if (!el.identityModeNote) return;
  el.identityModeNote.textContent = "オフの場合、素数大富豪discordの入室通知は「誰か」になります。オンの場合は表示名を載せます。募集投稿・大会参加にはオンが必要です。対戦画面ではどちらも表示名を使います。";
}

function bindElements() {
  [
    "connectionDot",
    "connectionLabel",
    "connectionStatus",
    "roomConnectionStatus",
    "serverLabel",
    "setupPanel",
    "roomPanel",
    "sideColumn",
    "logColumn",
    "registerPanel",
    "nameInput",
    "randomNameBtn",
    "publishNameToggle",
    "identityModeNote",
    "roomGroupPrimaryBtn",
    "roomGroupSecondaryBtn",
    "roomGroupTertiaryBtn",
    "tournamentTabNotice",
    "tournamentLobbyUnreadBadge",
    "roomPickerHint",
    "roomList",
    "practiceBtn",
    "recruitmentCount",
    "recruitmentList",
    "recruitmentForm",
    "recruitmentTime",
    "recruitmentName",
    "recruitmentRule",
    "recruitmentSubmitBtn",
    "recruitmentStatus",
    "soundToggleBtn",
    "leaveBtn",
    "roomBadge",
    "roomHeading",
    "nextHint",
    "playStatus",
    "playerList",
    "watcherList",
    "readyBtn",
    "addCpuBtn",
    "startBtn",
    "turnOrderSettings",
    "turnAlternationToggle",
    "turnAlternationFirstSelect",
    "turnAlternationNote",
    "turnAlternationSeriesPanel",
    "turnAlternationSeriesText",
    "endTurnAlternationSeriesBtn",
    "startRequestPanel",
    "startRequestText",
    "cancelStartRequestBtn",
    "startGameApprovalDialog",
    "startGameApprovalText",
    "startGameApprovalCountdown",
    "rejectStartGameBtn",
    "approveStartGameBtn",
    "reconnectPolicyNote",
    "cpuChooser",
    "cpuProfileSelect",
    "cpuProfileDescription",
    "cpuChooserCloseBtn",
    "confirmCpuBtn",
    "sampleBtn",
    "sampleSelect",
    "primeText",
    "compositeText",
    "saveRegisterBtn",
    "registerStatus",
    "registerLimitNote",
    "saveCustomizationToggle",
    "saveCustomizationNote",
    "fieldZone",
    "spectatorTurn",
    "playArea",
    "actionError",
    "fieldNumber",
    "fieldCards",
    "deckCount",
    "myHandMetric",
    "myHandLabel",
    "myHandCount",
    "opponentMetric",
    "opponentLabel",
    "opponentCounts",
    "turnClockMetric",
    "turnClockLabel",
    "turnClockValue",
    "assistRecommendedBtn",
    "assistStrongBtn",
    "assistEasyBtn",
    "assistRestBtn",
    "assistManyBtn",
    "assistList",
    "selectedTitle",
    "clearSelectionBtn",
    "selectedCards",
    "jokerControls",
    "compositeModeBtn",
    "compositePanel",
    "compositeTitle",
    "compositeCards",
    "compositeJokerControls",
    "compositeMulBtn",
    "compositePowBtn",
    "compositeClearBtn",
    "playBtn",
    "drawBtn",
    "passBtn",
    "handCards",
    "remainingFinishNotice",
    "turnBadge",
    "roomChatTab",
    "globalChatTab",
    "globalUnreadBadge",
    "globalChatGate",
    "enableGlobalChatBtn",
    "globalQuickMessages",
    "chatComposer",
    "roomLogBox",
    "globalLogBox",
    "chatInput",
    "chatBtn",
    "campaignResultDialog",
    "campaignDialogCloseBtn",
    "campaignResultTitle",
    "campaignResultMessage",
    "campaignShareBtn",
    "campaignResultPageLink",
    "tournamentPanel",
    "tournamentTitle",
    "tournamentStatusBadge",
    "tournamentSchedule",
    "tournamentRuleSummary",
    "tournamentMessage",
    "tournamentRegisterBtn",
    "tournamentWithdrawBtn",
    "tournamentPairing",
    "tournamentLeagueTable",
    "tournamentStandings",
    "tournamentTimingNote",
    "tournamentSpectatorPanel",
    "tournamentMatchCards",
    "tournamentSpectatorEmpty",
    "tournamentSpectatorBoard",
    "tournamentSpectatorTitle",
    "tournamentSpectatorStatus",
    "tournamentSpectatorTurn",
    "tournamentSpectatorDeck",
    "tournamentSpectatorFieldNumber",
    "tournamentSpectatorViewerCount",
    "tournamentSpectatorFieldCards",
    "tournamentSpectatorPlayers",
    "tournamentSpectatorScore",
    "gameColumn",
    "tournamentMatchLogBox",
    "tournamentDetails",
    "tournamentAvailability",
    "tournamentAvailabilityText",
    "tournamentResumeBtn",
    "tournamentRetireBtn",
    "tournamentStageControls",
    "tournamentSpectatorHeading",
    "tournamentShowMatchesBtn",
    "tournamentShowFinishedBtn",
    "tournamentFinishedPanel",
    "tournamentFinishedResult",
    "tournamentFinishedBoard",
    "tournamentSpectatorList",
    "tournamentChatTab",
    "tournamentMatchUnreadBadge",
    "chatPanelTitle",
    "roomChatTabLabel",
  ].forEach((id) => {
    el[id] = document.getElementById(id);
  });
}

function bindEvents() {
  const [primaryGroupKey, secondaryGroupKey, tertiaryGroupKey] = CONFIG.roomGroupOrder;
  el.randomNameBtn.addEventListener("click", setRandomName);
  el.nameInput.addEventListener("change", persistCurrentName);
  el.nameInput.addEventListener("blur", persistCurrentName);
  el.publishNameToggle.addEventListener("change", togglePublishName);
  el.roomGroupPrimaryBtn.addEventListener("click", () => selectRoomGroup(primaryGroupKey));
  if (secondaryGroupKey) {
    el.roomGroupSecondaryBtn.addEventListener("click", () => selectRoomGroup(secondaryGroupKey));
  }
  if (tertiaryGroupKey && el.roomGroupTertiaryBtn) {
    el.roomGroupTertiaryBtn.addEventListener("click", () => selectRoomGroup(tertiaryGroupKey));
  }
  el.roomList.addEventListener("click", (event) => {
    const roomButton = event.target.closest("[data-room-key]");
    if (roomButton) selectRoom(roomButton.dataset.roomKey);
  });
  el.practiceBtn.addEventListener("click", () => startFlow("enter"));
  if (el.recruitmentForm) el.recruitmentForm.addEventListener("submit", createRecruitment);
  if (el.recruitmentList) el.recruitmentList.addEventListener("click", (event) => {
    const button = event.target.closest("[data-delete-recruitment]");
    if (button) deleteRecruitment(button.dataset.deleteRecruitment);
  });
  el.soundToggleBtn.addEventListener("click", toggleSound);
  el.leaveBtn.addEventListener("click", leaveRoom);
  el.readyBtn.addEventListener("click", toggleReady);
  el.addCpuBtn.addEventListener("click", toggleCpu);
  el.cpuProfileSelect.addEventListener("change", selectCpuProfile);
  el.cpuChooserCloseBtn.addEventListener("click", closeCpuChooser);
  el.confirmCpuBtn.addEventListener("click", confirmCpuSelection);
  el.startBtn.addEventListener("click", startGame);
  if (el.turnAlternationToggle) {
    el.turnAlternationToggle.addEventListener("change", () => {
      state.turnAlternationEnabled = el.turnAlternationToggle.checked;
      renderTurnOrderSettings();
    });
  }
  if (el.turnAlternationFirstSelect) {
    el.turnAlternationFirstSelect.addEventListener("change", () => {
      state.turnAlternationFirst = el.turnAlternationFirstSelect.value;
    });
  }
  if (el.endTurnAlternationSeriesBtn) {
    el.endTurnAlternationSeriesBtn.addEventListener("click", endTurnAlternationSeries);
  }
  if (el.cancelStartRequestBtn) {
    el.cancelStartRequestBtn.addEventListener("click", cancelStartGameRequest);
  }
  if (el.approveStartGameBtn) {
    el.approveStartGameBtn.addEventListener("click", () => respondToStartGameRequest(true));
  }
  if (el.rejectStartGameBtn) {
    el.rejectStartGameBtn.addEventListener("click", () => respondToStartGameRequest(false));
  }
  if (el.startGameApprovalDialog) {
    el.startGameApprovalDialog.addEventListener("cancel", (event) => {
      event.preventDefault();
      respondToStartGameRequest(false);
    });
  }
  el.sampleBtn.addEventListener("click", loadSample);
  el.saveRegisterBtn.addEventListener("click", saveRegisteredNumbers);
  if (el.saveCustomizationToggle) {
    el.saveCustomizationToggle.addEventListener("change", toggleRegisteredCustomization);
  }
  el.clearSelectionBtn.addEventListener("click", clearSelection);
  el.compositeModeBtn.addEventListener("click", toggleCompositeMode);
  el.compositeMulBtn.addEventListener("click", () => addCompositeOp("×"));
  el.compositePowBtn.addEventListener("click", () => addCompositeOp("^"));
  el.compositeClearBtn.addEventListener("click", () => {
    clearCompositeMode();
    renderAll();
  });
  el.playBtn.addEventListener("click", playSelected);
  el.drawBtn.addEventListener("click", () => send({ type: "draw_card" }));
  el.passBtn.addEventListener("click", () => send({ type: "pass" }));
  el.roomChatTab.addEventListener("click", () => switchChatMode("room"));
  el.globalChatTab.addEventListener("click", () => switchChatMode("global"));
  el.enableGlobalChatBtn.addEventListener("click", enableGlobalChat);
  document.querySelectorAll("[data-global-template]").forEach((button) => {
    button.addEventListener("click", () => sendGlobalTemplate(button.dataset.globalTemplate));
  });
  el.chatBtn.addEventListener("click", sendChat);
  el.chatInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") sendChat();
  });
  el.assistRecommendedBtn.addEventListener("click", () => setAssistOrder("recommended"));
  el.assistStrongBtn.addEventListener("click", () => setAssistOrder("strong"));
  el.assistEasyBtn.addEventListener("click", () => setAssistOrder("weak"));
  el.assistRestBtn.addEventListener("click", toggleAssistRest);
  el.assistManyBtn.addEventListener("click", toggleAssistLimit);
  el.campaignDialogCloseBtn.addEventListener("click", closeCampaignResult);
  if (el.tournamentRegisterBtn) el.tournamentRegisterBtn.addEventListener("click", registerForTournament);
  if (el.tournamentWithdrawBtn) el.tournamentWithdrawBtn.addEventListener("click", withdrawFromTournament);
  el.tournamentResumeBtn?.addEventListener("click", () => send({type: "tournament_resume_accepting"}));
  el.tournamentRetireBtn?.addEventListener("click", () => {
    if (window.confirm("大会を棄権すると、残りの対戦が不戦敗となり、この開催回は観戦のみになります。棄権しますか？")) send({type: "tournament_retire"});
  });
  el.tournamentChatTab?.addEventListener("click", () => switchChatMode("match"));
  el.tournamentShowMatchesBtn?.addEventListener("click", showTournamentMatchList);
  el.tournamentShowFinishedBtn?.addEventListener("click", () => {
    if (!state.tournamentFinishedMatch || state.roomState === "playing") return;
    stopTournamentWatch();
    state.tournamentView = "finished";
    renderAll();
  });
  if (el.tournamentMatchCards) {
    el.tournamentMatchCards.addEventListener("click", (event) => {
      const button = event.target.closest("[data-tournament-match-id]");
      if (button) watchTournamentMatch(button.dataset.tournamentMatchId);
    });
  }
  const unlockSoundOnFirstRelevantClick = (event) => {
    if (event.target.closest(".room-group-choice-card, .room-slot-card")) return;
    document.removeEventListener("click", unlockSoundOnFirstRelevantClick, true);
    if (state.soundEnabled) unlockSoundPlayback();
  };
  document.addEventListener("click", unlockSoundOnFirstRelevantClick, true);
}

function currentRoomOption() {
  return CONFIG.rooms[state.selectedRoomKey] || CONFIG.rooms[CONFIG.defaultRoomKey];
}

function currentRoomId() {
  return currentRoomOption().roomId;
}

function isTournamentRoom() {
  return Boolean(CONFIG.features.tournament && currentRoomOption().tournament);
}

function currentRoomGroupOption() {
  return CONFIG.roomGroups[state.selectedRoomGroupKey] || CONFIG.roomGroups[CONFIG.defaultRoomGroupKey];
}

function registeredCustomizationGroupKey() {
  return currentRoomOption().roomGroupKey || state.selectedRoomGroupKey;
}

function readRegisteredCustomizations() {
  try {
    const parsed = JSON.parse(localStorage.getItem(REGISTERED_CUSTOMIZATION_KEY) || "{}");
    const groups = parsed?.groups && typeof parsed.groups === "object" ? parsed.groups : parsed;
    const result = {};
    CONFIG.roomGroupOrder.forEach((groupKey) => {
      const item = groups?.[groupKey];
      if (!item || typeof item !== "object" || item.enabled !== true) return;
      result[groupKey] = {
        enabled: true,
        prime_text: typeof item.prime_text === "string" ? item.prime_text : "",
        composite_text: typeof item.composite_text === "string" ? item.composite_text : "",
        updated_at: typeof item.updated_at === "string" ? item.updated_at : "",
      };
    });
    return result;
  } catch {
    return {};
  }
}

function writeRegisteredCustomizations() {
  try {
    localStorage.setItem(REGISTERED_CUSTOMIZATION_KEY, JSON.stringify({
      version: 1,
      groups: state.registeredCustomizations,
    }));
    return true;
  } catch {
    return false;
  }
}

function currentRegisteredCustomization(groupKey = registeredCustomizationGroupKey()) {
  return state.registeredCustomizations[groupKey] || null;
}

function hasSavedRegisteredCustomization(groupKey = registeredCustomizationGroupKey()) {
  const customization = currentRegisteredCustomization(groupKey);
  return Boolean(customization?.enabled && customization.updated_at);
}

function rememberAcceptedRegistration(groupKey, primeText, compositeText) {
  const accepted = {
    prime_text: String(primeText ?? ""),
    composite_text: String(compositeText ?? ""),
  };
  state.acceptedRegistrationByGroup[groupKey] = accepted;
  const customization = currentRegisteredCustomization(groupKey);
  if (!customization?.enabled) return null;
  state.registeredCustomizations[groupKey] = {
    enabled: true,
    ...accepted,
    updated_at: new Date().toISOString(),
  };
  return writeRegisteredCustomizations();
}

function toggleRegisteredCustomization() {
  if (!el.saveCustomizationToggle) return;
  const groupKey = registeredCustomizationGroupKey();
  if (!el.saveCustomizationToggle.checked) {
    delete state.registeredCustomizations[groupKey];
    const removed = writeRegisteredCustomizations();
    el.registerStatus.textContent = removed
      ? `${currentRoomGroupOption().label}の保存を解除しました。現在の対局中は内容を維持します。`
      : "ブラウザの保存設定を解除できませんでした。";
    renderRegisteredCustomization();
    return;
  }

  state.registeredCustomizations[groupKey] = {
    enabled: true,
    prime_text: "",
    composite_text: "",
    updated_at: "",
  };
  const accepted = state.acceptedRegistrationByGroup[groupKey];
  const saved = accepted
    ? rememberAcceptedRegistration(groupKey, accepted.prime_text, accepted.composite_text)
    : writeRegisteredCustomizations();
  if (!saved) {
    delete state.registeredCustomizations[groupKey];
    el.saveCustomizationToggle.checked = false;
    el.registerStatus.textContent = "ブラウザにカスタマイズを保存できませんでした。";
  } else {
    el.registerStatus.textContent = accepted
      ? `${currentRoomGroupOption().label}の現在の登録内容を保存しました。`
      : "次に登録またはサンプル読込した内容を保存します。";
  }
  renderRegisteredCustomization();
}

function renderRegisteredCustomization() {
  if (!el.saveCustomizationToggle || !el.saveCustomizationNote) return;
  const groupKey = registeredCustomizationGroupKey();
  const customization = currentRegisteredCustomization(groupKey);
  const groupLabel = CONFIG.roomGroups[groupKey]?.label || currentRoomGroupOption().label;
  el.saveCustomizationToggle.checked = Boolean(customization?.enabled);
  el.saveCustomizationNote.textContent = customization?.enabled
    ? customization.updated_at
      ? `${groupLabel}用としてこのブラウザに保存済みです。`
      : `${groupLabel}で次に登録またはサンプル読込した内容を保存します。`
    : `${groupLabel}では入室時に部屋の既定表を読み込みます。`;
}

function selectRoomGroup(roomGroupKey) {
  if (state.roomJoined || !CONFIG.roomGroups[roomGroupKey]) return;
  state.selectedRoomGroupKey = roomGroupKey;
  const rememberedRoomKey = state.selectedRoomsByGroup[roomGroupKey];
  const firstAvailableRoomKey = CONFIG.roomGroups[roomGroupKey].roomKeys.find(isRoomSelectable);
  const roomKey = isRoomSelectable(rememberedRoomKey)
    ? rememberedRoomKey
    : firstAvailableRoomKey || CONFIG.roomGroups[roomGroupKey].roomKeys[0];
  selectRoom(roomKey);
}

function selectRoom(roomKey) {
  if (state.roomJoined || !CONFIG.rooms[roomKey] || !isRoomSelectable(roomKey)) return;
  state.selectedRoomKey = roomKey;
  state.selectedRoomGroupKey = CONFIG.rooms[roomKey].roomGroupKey;
  state.selectedRoomsByGroup[state.selectedRoomGroupKey] = roomKey;
  state.hnpChallengeEnabled = CONFIG.features.hnpChallenge && !!state.roomHnpChallengeEnabled[currentRoomId()];
  state.allowComposite = state.roomAllowComposite?.[currentRoomId()] !== false;
  state.assistEnabled = CONFIG.features.assist && !!state.roomAssistEnabled?.[currentRoomId()];
  state.currentRoomHasCpu = false;
  state.cpuChooserOpen = false;
  state.selectedCpuKey = "";
  renderSampleOptions();
  setSampleSelectToRoomDefault();
  renderRoomChoice();
  renderAll();
}

function setSampleSelectToRoomDefault() {
  const key = currentRoomOption().defaultSampleKey || CONFIG.defaultSampleKey;
  if ([...el.sampleSelect.options].some((option) => option.value === key)) {
    el.sampleSelect.value = key;
  }
}

function isRoomAvailable(roomKey) {
  if (!CONFIG.rooms[roomKey]) return false;
  if (!state.roomCountsLoaded) return true;
  return Object.prototype.hasOwnProperty.call(state.roomCounts, CONFIG.rooms[roomKey].roomId);
}

function isRoomFull(roomKey) {
  if (!isRoomAvailable(roomKey)) return false;
  return (state.roomCounts[CONFIG.rooms[roomKey].roomId] || 0) >= CONFIG.maxRoomPlayers;
}

function isRoomSelectable(roomKey) {
  return isRoomAvailable(roomKey) && !isRoomFull(roomKey);
}

function readConnectionDiagnostics() {
  try {
    const records = JSON.parse(sessionStorage.getItem(CONNECTION_DIAGNOSTICS_KEY) || "[]");
    return Array.isArray(records) ? records.slice(-40) : [];
  } catch {
    return [];
  }
}

function recordConnectionDiagnostic(event, details = {}) {
  const record = {
    at: new Date().toISOString(),
    event,
    visibility: document.visibilityState || "unknown",
    online: typeof navigator === "undefined" ? null : navigator.onLine,
    ...details,
  };
  state.connectionDiagnostics.push(record);
  state.connectionDiagnostics = state.connectionDiagnostics.slice(-40);
  try {
    sessionStorage.setItem(CONNECTION_DIAGNOSTICS_KEY, JSON.stringify(state.connectionDiagnostics));
  } catch {}
  // Local diagnostics only: no names, room tokens, hand data or server uploads.
  console.info("[PrimeQK connection]", record);
}

window.getPrimeQkConnectionDiagnostics = () => JSON.parse(JSON.stringify(state.connectionDiagnostics));

function resumeConnectionIfClosed() {
  if (state.reconnectSuppressed) return;
  if (state.ws && state.ws.readyState !== WebSocket.CLOSED) return;
  clearTimeout(state.reconnectTimer);
  state.reconnectTimer = null;
  connect();
}

function initializeConnectionLifecycle() {
  window.addEventListener("online", () => {
    recordConnectionDiagnostic("online");
    resumeConnectionIfClosed();
  });
  window.addEventListener("offline", () => recordConnectionDiagnostic("offline"));
  document.addEventListener("visibilitychange", () => {
    recordConnectionDiagnostic("visibility");
    if (document.visibilityState === "visible") resumeConnectionIfClosed();
  });
}

function connect() {
  if (state.reconnectSuppressed) return;
  if (state.ws && [WebSocket.OPEN, WebSocket.CONNECTING].includes(state.ws.readyState)) return;
  clearTimeout(state.reconnectTimer);
  state.reconnectTimer = null;
  setConnection("connecting", "接続中", CONFIG.wsUrl);
  const socket = new WebSocket(CONFIG.wsUrl);
  state.ws = socket;
  const startedAt = Date.now();
  let openedAt = null;
  let lastMessageAt = null;
  recordConnectionDiagnostic("connecting");

  socket.addEventListener("open", () => {
    if (state.ws !== socket) return;
    openedAt = Date.now();
    recordConnectionDiagnostic("open", { connectMs: openedAt - startedAt });
    state.connected = true;
    setConnection("online", "接続済み", `${CONFIG.lobbyName} / ${Object.keys(CONFIG.rooms).length}部屋`);
    if (CONFIG.features.practiceAuth) {
      state.practiceAuthorized = false;
      const accessToken = readPracticeAccessToken();
      if (accessToken) authorizeCompositePractice(accessToken);
    } else {
      requestInitialLobbyState();
    }
    clearInterval(state.roomCountsTimer);
    state.roomCountsTimer = setInterval(() => {
      if (state.appMode === "setup" && state.practiceAuthorized) {
        send({ type: "get_room_counts" });
        requestRecruitments();
      }
    }, 5000);
    renderAll();
  });

  socket.addEventListener("message", (event) => {
    if (state.ws !== socket) return;
    lastMessageAt = Date.now();
    const message = JSON.parse(event.data);
    handleMessage(message);
  });

  socket.addEventListener("close", (event) => {
    if (state.ws !== socket) return;
    recordConnectionDiagnostic("close", {
      code: event.code,
      reason: String(event.reason || "").slice(0, 160),
      wasClean: event.wasClean,
      connectedMs: openedAt === null ? null : Date.now() - openedAt,
      lastMessageAgoMs: lastMessageAt === null ? null : Date.now() - lastMessageAt,
    });
    state.connected = false;
    clearStartGameRequest();
    state.recruitmentSubmitPending = false;
    state.globalChatSubscribed = false;
    state.globalChatJoining = false;
    if (CONFIG.features.practiceAuth) {
      state.practiceAuthorized = false;
      updatePracticeAuthUi("");
    }
    clearInterval(state.roomCountsTimer);
    state.roomCountsTimer = null;
    clearTimeout(state.reconnectTimer);
    state.reconnectTimer = null;
    if (event.code === 4001) {
      // The server explicitly moved this seat to another connection. Retrying
      // with the same token would repeatedly disconnect that new connection.
      state.reconnectSuppressed = true;
      setConnection("error", "別の接続へ移動しました", "このタブで再開する場合はページを再読み込みしてください");
      log("system", "席が別の接続へ引き継がれたため、このタブの自動再接続を停止しました。（接続コード4001）");
      renderAll();
      return;
    }
    setConnection("error", "切断されました", "2秒後に自動再接続します");
    log("system", `サーバーとの接続が切れました。対戦中は${state.playingDisconnectGraceSeconds}秒、待機中は${state.waitingDisconnectGraceSeconds}秒まで自動復帰を試みます。（接続コード${event.code}）`);
    state.reconnectTimer = window.setTimeout(connect, 2000);
    renderAll();
  });

  socket.addEventListener("error", () => {
    if (state.ws !== socket) return;
    recordConnectionDiagnostic("error");
    state.connected = false;
    state.globalChatSubscribed = false;
    state.globalChatJoining = false;
    clearInterval(state.roomCountsTimer);
    state.roomCountsTimer = null;
    setConnection("error", "接続エラー", "サーバーに接続できませんでした");
    renderAll();
  });
}

function handleMessage(msg) {
  switch (msg.type) {
    case "your_id":
      state.playerId = msg.id;
      break;
    case "private_rooms_authorization":
    case "composite_practice_authorization":
      state.practiceAuthorized = !!msg.authorized;
      updatePracticeAuthUi(msg.message || "");
      if (state.practiceAuthorized) {
        requestInitialLobbyState();
      } else {
        clearPracticeAccessToken();
      }
      break;
    case "room_counts":
      state.roomCounts = msg.counts || {};
      state.roomCountsLoaded = true;
      state.roomRules = msg.rules || {};
      state.roomRuleDetails = msg.rule_details || {};
      state.roomCpuProfiles = msg.cpu_profiles || {};
      state.roomHnpChallengeEnabled = msg.hnp_challenge_enabled || {};
      state.roomRegisteredNumberLimits = msg.registered_number_limits || {};
      state.roomTurnTimeLimits = msg.turn_time_limits || {};
      state.roomAllowComposite = msg.allow_composite || {};
      state.roomAssistEnabled = msg.assist_enabled || {};
      state.tournaments = msg.tournaments || {};
      if (isTournamentRoom()) setTournamentState(state.tournaments[currentRoomId()] || null);
      if (!isRoomSelectable(state.selectedRoomKey)) {
        const fallbackRoomKey = currentRoomGroupOption().roomKeys.find(isRoomSelectable)
          || Object.keys(CONFIG.rooms).find(isRoomSelectable);
        if (fallbackRoomKey) {
          state.selectedRoomKey = fallbackRoomKey;
          state.selectedRoomGroupKey = CONFIG.rooms[fallbackRoomKey].roomGroupKey;
          state.selectedRoomsByGroup[state.selectedRoomGroupKey] = fallbackRoomKey;
        }
      }
      state.hnpChallengeEnabled = CONFIG.features.hnpChallenge && !!state.roomHnpChallengeEnabled[currentRoomId()];
      state.allowComposite = state.roomAllowComposite[currentRoomId()] !== false;
      state.assistEnabled = CONFIG.features.assist && !!state.roomAssistEnabled[currentRoomId()];
      state.sampleOptions = msg.registered_sample_options || [];
      renderSampleOptions();
      break;
    case "recruitments":
      state.recruitments = Array.isArray(msg.items) ? msg.items : [];
      state.recruitmentMaxCount = Number(msg.max_count) || 5;
      state.recruitmentSubmitPending = false;
      if (msg.notice) setRecruitmentStatus(msg.notice, "success");
      break;
    case "recruitment_error":
      state.recruitmentSubmitPending = false;
      setRecruitmentStatus(msg.message || "募集を更新できませんでした。", "error");
      break;
    case "name_set":
      state.playerName = msg.name || state.playerName;
      el.nameInput.value = state.playerName;
      persistCurrentName();
      break;
    case "room_state_initialization":
      acceptSpecialRoomState(msg);
      state.roomJoined = true;
      state.roomState = msg.room_state || "waiting";
      state.turnAlternationSeries = msg.turn_alternation_series || null;
      state.appMode = msg.room_state === "playing" ? "playing" : "room";
      if (isTournamentRoom() && msg.room_state === "playing") state.tournamentView = "own";
      state.playingDisconnectGraceSeconds = msg.playing_disconnect_grace_seconds ?? state.playingDisconnectGraceSeconds;
      state.waitingDisconnectGraceSeconds = msg.waiting_disconnect_grace_seconds ?? state.waitingDisconnectGraceSeconds;
      syncTurnClock(msg);
      if (typeof msg.hnp_challenge_enabled === "boolean") {
        state.hnpChallengeEnabled = CONFIG.features.hnpChallenge && msg.hnp_challenge_enabled;
      }
      if (typeof msg.allow_composite === "boolean") state.allowComposite = msg.allow_composite;
      if (typeof msg.assist_enabled === "boolean") {
        state.assistEnabled = CONFIG.features.assist && msg.assist_enabled;
      }
      if (isTournamentRoom()) {
        setTournamentState(msg.tournament || state.tournaments[currentRoomId()] || null);
        const resumeToken = tournamentResumeToken(state.tournament?.run_id);
        if (resumeToken && state.tournament?.status !== "unavailable") {
          send({ type: "tournament_register", resume_token: resumeToken });
        }
      }
      continuePendingFlowAfterJoin();
      break;
    case "room_session":
      if (msg.resume_token && msg.room_id) saveRoomResumeToken(msg.room_id, msg.resume_token);
      if (msg.status === "resumed") log("system", "切断前の席と手札へ復帰しました。");
      if (msg.display_name) {
        state.playerName = msg.display_name;
        el.nameInput.value = state.playerName;
        persistCurrentName();
      }
      state.playingDisconnectGraceSeconds = msg.playing_disconnect_grace_seconds ?? state.playingDisconnectGraceSeconds;
      state.waitingDisconnectGraceSeconds = msg.waiting_disconnect_grace_seconds ?? state.waitingDisconnectGraceSeconds;
      break;
    case "room_left":
      if (msg.room_id) removeRoomResumeToken(msg.room_id);
      if (!msg.room_id || msg.room_id === currentRoomId()) resetRoomView();
      if (msg.message) log("system", msg.message);
      break;
    case "update_room_status":
      if (msg.room_id === currentRoomId()) {
        acceptSpecialRoomState(msg);
        const nextPlayers = msg.player_list || [];
        state.roomCounts[currentRoomId()] = msg.count;
        state.currentRoomHasCpu = nextPlayers.some((player) => player.is_cpu);
        if (state.currentRoomHasCpu) state.cpuChooserOpen = false;
        state.roomCpuProfiles[currentRoomId()] = msg.cpu_profiles || state.roomCpuProfiles[currentRoomId()] || [];
        state.turnAlternationSeries = msg.turn_alternation_series || null;
        if (isTournamentRoom() && msg.tournament) setTournamentState(msg.tournament);
        if (typeof msg.hnp_challenge_enabled === "boolean") state.hnpChallengeEnabled = msg.hnp_challenge_enabled;
        detectPlayerJoined(nextPlayers);
        renderPlayers(nextPlayers, msg.waiting_count || 0);
        continuePendingFlowAfterCpuStatus();
      }
      break;
    case "tournament_update":
      setTournamentState(msg.tournament || null);
      break;
    case "tournament_registration":
      state.tournamentParticipantId = msg.participant_id || null;
      if (msg.display_name) {
        state.playerName = msg.display_name;
        el.nameInput.value = state.playerName;
        persistCurrentName();
      }
      if (msg.resume_token && msg.tournament?.run_id) {
        saveTournamentResumeToken(msg.tournament.run_id, msg.resume_token);
      }
      setTournamentState(msg.tournament || state.tournament);
      log("system", msg.status === "resumed" ? "大会参加情報を復元しました。" : "大会に参加登録しました。");
      break;
    case "tournament_session_conflict": {
      setTournamentState(msg.tournament || state.tournament);
      const takeOver = state.publishName && window.confirm(
        "同じ大会参加権が別のタブで使用中です。このタブへ参加権を引き継ぎますか？\n\nキャンセルすると、このタブでは観戦を続けます。",
      );
      if (takeOver) {
        send({
          type: "tournament_register",
          resume_token: tournamentResumeToken(msg.run_id || state.tournament?.run_id),
          takeover: true,
        });
      } else {
        log("system", "大会参加権は別タブに残し、このタブでは観戦を続けます。");
      }
      break;
    }
    case "session_replaced":
      clearStartGameRequest();
      state.turnAlternationEnabled = false;
      state.turnAlternationFirst = "random";
      state.turnAlternationSeries = null;
      state.roomJoined = false;
      state.appMode = "setup";
      state.roomState = "waiting";
      state.isWaiting = false;
      state.tournamentView = "list";
      state.tournamentObservedMatchId = null;
      state.tournamentObservedMatch = null;
      clearTurnClock();
      if (msg.room_id) removeRoomResumeToken(msg.room_id);
      log("system", msg.message || "この参加情報は別のタブへ引き継がれました。");
      break;
    case "tournament_match_call":
      setTournamentState(msg.tournament || state.tournament);
      log("system", msg.message || "あなたの対戦です。呼び出しの「この対戦に参加」を押してください。");
      playPlayerJoinedSound();
      break;
    case "tournament_match_ready_ack":
      setTournamentState(msg.tournament || state.tournament);
      log("system", "対戦への参加を受け付けました。相手の確認を待っています。");
      break;
    case "tournament_match_started":
      setTournamentState(msg.tournament || state.tournament);
      state.tournamentView = "own";
      state.tournamentOwnMatch = ownTournamentMatch() || { match_id: msg.match_id, round_no: msg.round_no, sequence_no: msg.sequence_no };
      state.tournamentFinishedMatch = null;
      el.tournamentFinishedBoard?.replaceChildren();
      state.tournamentObservedMatchId = null;
      state.tournamentObservedMatch = null;
      logTournamentMatch("system", `${tournamentMatchLabel(state.tournamentOwnMatch)} ${state.tournamentOwnMatch.player1_name || ""} vs ${state.tournamentOwnMatch.player2_name || ""} の対戦を開始しました。`);
      break;
    case "tournament_return_to_lobby":
      setTournamentState(msg.tournament || state.tournament);
      state.appMode = "room";
      state.roomState = "waiting";
      clearTurnClock();
      log("system", "対戦が終了しました。次の呼び出しまで観戦できます。");
      break;
    case "tournament_match_summary":
      updateTournamentMatchSummary(msg.match);
      break;
    case "tournament_match_view_update":
      if (msg.match?.match_id !== state.tournamentObservedMatchId || state.tournamentView !== "watch") break;
      state.tournamentObservedMatch = msg.match || null;
      updateTournamentMatchSummary(msg.match);
      break;
    case "tournament_match_view_ended":
      if (msg.match?.match_id !== state.tournamentObservedMatchId || state.tournamentView !== "watch") break;
      state.tournamentObservedMatch = msg.match || null;
      updateTournamentMatchSummary(msg.match);
      break;
    case "tournament_score_record":
      logTournamentScoreRecord(msg);
      if (state.chatMode !== "room") state.tournamentLobbyUnreadCount += 1;
      break;
    case "tournament_withdrawn":
      removeTournamentResumeToken(msg.run_id);
      state.tournamentParticipantId = null;
      setTournamentState(msg.tournament || state.tournament);
      log("system", "大会参加を取り消しました。");
      break;
    case "registered_numbers_updated":
    case "registered_primes_updated":
      renderRegisteredStatus(msg);
      state.sampleLoadedForFlow = true;
      continuePendingFlowAfterRegistration();
      break;
    case "start_game_request_pending":
      syncServerClock(msg.server_now);
      state.startGameRequest = { ...msg, role: "requester" };
      state.startGameRequestActionPending = false;
      log("system", `${msg.opponent_name || "相手"}へ手番交互の開始申請を送りました。`);
      break;
    case "start_game_approval_required":
      syncServerClock(msg.server_now);
      state.startGameRequest = { ...msg, role: "opponent" };
      state.startGameRequestActionPending = false;
      log("system", `${msg.requester_name || "相手"}から手番交互の開始申請が届きました。`);
      break;
    case "start_game_request_resolved":
      syncServerClock(msg.server_now);
      if (!state.startGameRequest || state.startGameRequest.request_id === msg.request_id) {
        clearStartGameRequest();
      }
      log(msg.status === "accepted" ? "system" : "error", msg.message || "開始申請を終了しました。");
      break;
    case "game_start":
      if (isTournamentRoom()) {
        state.tournamentView = "own";
        state.tournamentOwnMatch = ownTournamentMatch() || state.tournamentOwnMatch;
        state.tournamentFinishedMatch = null;
        state.tournamentObservedMatchId = null;
        state.tournamentObservedMatch = null;
        el.tournamentFinishedBoard?.replaceChildren();
      }
      clearStartGameRequest();
      state.appMode = "playing";
      state.roomState = "playing";
      state.firstPlayerId = null;
      state.turnOrderIds = [];
      syncTurnClock(msg);
      if (typeof msg.hnp_challenge_enabled === "boolean") state.hnpChallengeEnabled = msg.hnp_challenge_enabled;
      clearFlowPreview(false);
      clearSelection();
      break;
    case "deal":
      state.hand = msg.your_hand || [];
      clearSelection();
      scheduleAssist();
      break;
    case "hand_update":
      state.hand = msg.your_hand || [];
      renderHand();
      scheduleAssist();
      break;
    case "game_update":
      state.appMode = msg.state === "playing" ? "playing" : state.appMode;
      state.roomState = msg.state || state.roomState;
      state.currentTurn = msg.current_turn || "";
      state.firstPlayerId = msg.first_player_id || state.firstPlayerId;
      state.turnOrderIds = msg.turn_order_ids || [];
      state.currentRoomHasCpu = (msg.player_list || []).some((player) => player.is_cpu);
      syncTurnClock(msg);
      if (isTournamentRoom() && msg.tournament) setTournamentState(msg.tournament);
      if (typeof msg.hnp_challenge_enabled === "boolean") state.hnpChallengeEnabled = msg.hnp_challenge_enabled;
      renderField(msg);
      renderPlayers(msg.player_list || [], null);
      if (isTournamentRoom() && msg.state === "playing") {
        state.tournamentView = "own";
        state.tournamentOwnMatch = ownTournamentMatch() || state.tournamentOwnMatch;
      }
      scheduleAssist();
      break;
    case "turn_update":
    case "next_turn":
      setActionError("");
      state.currentTurn = msg.current_turn || "";
      syncTurnClock(msg);
      scheduleAssist();
      break;
    case "prime_assist_result":
      if (!state.assistEnabled) break;
      if (
        Number.isInteger(msg.assist_request_id)
        && msg.assist_request_id !== state.assistRequestVersion
      ) {
        break;
      }
      state.lastAssistCandidates = msg.candidates || [];
      state.remainingFinishExists = typeof msg.remaining_finish_exists === "boolean"
        ? msg.remaining_finish_exists
        : state.lastAssistCandidates.some(candidateFinishesRemaining);
      renderHand();
      renderAssist();
      break;
    case "action_result":
      if (msg.action === "pass" && msg.reason === "turn_timeout" && msg.player_id === state.playerId) {
        turnSoundClock = null;
        playEffectSound(getTurnEffectAudio("turn-timeout"));
      }
      if (msg.action === "field_flow") {
        showFlowPreview(msg.played_cards || [], msg.number);
      }
      break;
    case "penalty":
      break;
    case "game_over":
      if (isTournamentRoom() && !state.tournamentFinishedMatch) captureTournamentFinishedMatch(msg);
      state.roomState = msg.state || "waiting";
      state.appMode = "room";
      state.hand = [];
      state.firstPlayerId = null;
      clearTurnClock();
      clearFlowPreview(false);
      clearSelection();
      break;
    case "campaign_result":
      if (CONFIG.features.campaign) showCampaignResult(msg);
      break;
    case "score_record":
      logScoreRecord(
        msg.lines || [],
        msg.scope === "tournament_match" ? el.tournamentMatchLogBox : el.roomLogBox,
        msg.conversion_notes || [],
      );
      break;
    case "turn_alternation_series_record":
      state.turnAlternationSeries = null;
      logTurnAlternationSeriesRecord(msg);
      break;
    case "chat":
      if (msg.scope === "tournament_match") {
        logTournamentMatch(msg.sender || "system", msg.message || "", msg.action);
      } else {
        log(msg.sender || "chat", msg.message || "", el.roomLogBox, msg.action);
        if (msg.scope === "tournament_lobby" && state.chatMode !== "room") {
          state.tournamentLobbyUnreadCount += 1;
        }
      }
      break;
    case "global_chat_joined":
      state.globalChatSubscribed = true;
      state.globalChatJoining = false;
      state.globalUnreadCount = 0;
      logGlobalSystem(msg.notice || "グローバルチャットを表示しました。");
      break;
    case "global_chat_left":
      state.globalChatSubscribed = false;
      state.globalChatJoining = false;
      state.chatMode = "room";
      break;
    case "global_chat":
      logGlobalChat(msg);
      if (state.chatMode !== "global") state.globalUnreadCount += 1;
      break;
    case "error":
      const failedRegistrationRequest = state.pendingRegistrationRequest;
      state.pendingRegistrationRequest = null;
      if (state.roomState === "playing" && state.isWaiting
          && !failedRegistrationRequest && !String(msg.code || "").includes("chat")) {
        setActionError(msg.message || "操作を受け付けられませんでした。");
      }
      if (msg.code === "registered_number_limit") {
        el.registerStatus.textContent = msg.message || "登録数が上限を超えています";
      }
      if (String(msg.code || "").startsWith("start_game_")) {
        state.startGameRequestActionPending = false;
      }
      if (failedRegistrationRequest?.kind === "restore") {
        log("error", "保存したカスタマイズを復元できなかったため、部屋の既定表を読み込みます。");
        loadSample();
      }
      if (msg.code === "tournament_match_chat") {
        logTournamentMatch("error", msg.message || "対戦チャットを送信できませんでした。");
      } else if (state.chatMode === "global") {
        state.globalChatJoining = false;
        logGlobalSystem(msg.message || "エラーが発生しました。");
      } else {
        log("error", msg.message || "エラーが発生しました。");
      }
      break;
  }
  renderAll();
}

function setTournamentState(tournament) {
  syncServerClock(tournament?.server_now);
  if (tournament?.run_id && state.tournamentChatRunId !== tournament.run_id) {
    state.tournamentChatRunId = tournament.run_id;
    state.tournamentParticipantId = tournament.viewer_participant_id || null;
    state.tournamentView = "list";
    state.tournamentOwnMatch = null;
    state.tournamentFinishedMatch = null;
    state.tournamentObservedMatchId = null;
    state.tournamentObservedMatch = null;
    state.tournamentLobbyUnreadCount = 0;
    state.tournamentMatchUnreadCount = 0;
    el.roomLogBox?.replaceChildren();
    el.tournamentMatchLogBox?.replaceChildren();
    el.tournamentFinishedBoard?.replaceChildren();
  }
  state.tournament = tournament;
  const ownUpdate = (tournament?.active_matches || []).find(item => item.match_id === state.tournamentOwnMatch?.match_id);
  if (ownUpdate) state.tournamentOwnMatch = { ...state.tournamentOwnMatch, ...ownUpdate };
  (tournament?.active_matches || []).forEach((match) => syncServerClock(match.server_now));
  if (tournament?.room_id) state.tournaments[tournament.room_id] = tournament;
  if (tournament?.viewer_participant_id) {
    state.tournamentParticipantId = tournament.viewer_participant_id;
  }
}

function updateTournamentMatchSummary(match) {
  if (!match || !state.tournament) return;
  syncServerClock(match.server_now);
  const matches = [...(state.tournament.active_matches || [])];
  const index = matches.findIndex((item) => item.match_id === match.match_id);
  if (index >= 0) matches[index] = { ...matches[index], ...match };
  else matches.push(match);
  state.tournament.active_matches = matches;
  if (state.tournamentOwnMatch?.match_id === match.match_id) {
    state.tournamentOwnMatch = { ...state.tournamentOwnMatch, ...match };
  }
  if (state.tournamentObservedMatchId === match.match_id) {
    state.tournamentObservedMatch = { ...(state.tournamentObservedMatch || {}), ...match };
  }
}

function ownTournamentMatch() {
  if (!state.tournamentParticipantId) return null;
  return (state.tournament?.active_matches || []).find((match) => (
    [match.player1_id, match.player2_id].includes(state.tournamentParticipantId)
    && ["called", "playing"].includes(match.status)
  )) || null;
}

function stopTournamentWatch() {
  if (state.tournamentObservedMatchId) send({ type: "tournament_unwatch_match" });
  state.tournamentObservedMatchId = null;
  state.tournamentObservedMatch = null;
}

function showTournamentMatchList() {
  if (!state.roomJoined || !isTournamentRoom() || state.roomState === "playing") return;
  stopTournamentWatch();
  state.tournamentView = "list";
  renderAll();
}

function watchTournamentMatch(matchId) {
  if (!matchId || !state.roomJoined || !isTournamentRoom() || state.roomState === "playing") return;
  const match = (state.tournament?.active_matches || []).find(item => item.match_id === matchId);
  if (!match || !["called", "playing"].includes(match.status)) return;
  state.tournamentObservedMatchId = matchId;
  state.tournamentObservedMatch = match;
  state.tournamentView = "watch";
  send({ type: "tournament_watch_match", match_id: matchId });
  renderAll();
}

function captureTournamentFinishedMatch(message) {
  if (!el.tournamentFinishedBoard || !state.tournamentOwnMatch) return;
  state.tournamentFinishedMatch = { ...state.tournamentOwnMatch, winner_name: message.winner, status: "completed" };
  const board = el.gameColumn.cloneNode(true);
  board.classList.remove("hidden");
  board.removeAttribute("id");
  const badge = board.querySelector("#turnBadge");
  if (badge) badge.textContent = "対戦終了";
  const clock = board.querySelector("#turnClockValue");
  if (clock) clock.textContent = "終了";
  const clockLabel = board.querySelector("#turnClockLabel");
  if (clockLabel) clockLabel.textContent = "時間";
  board.querySelector("#turnClockMetric")?.setAttribute("aria-label", "対戦終了");
  board.querySelectorAll(".clock-warning, .clock-danger, .clock-urgent").forEach(node => {
    node.classList.remove("clock-warning", "clock-danger", "clock-urgent");
  });
  if (!state.hand.length) board.querySelector("#handCards").textContent = "手札 0枚";
  board.querySelectorAll("[id]").forEach(node => node.removeAttribute("id"));
  board.querySelectorAll("button, input, select").forEach(node => { node.disabled = true; });
  el.tournamentFinishedBoard.replaceChildren(board);
  state.tournamentView = "finished";
}

function readTournamentTokens() {
  try {
    return JSON.parse(localStorage.getItem(TOURNAMENT_TOKEN_KEY) || "{}") || {};
  } catch {
    return {};
  }
}

function tournamentResumeToken(runId) {
  if (!state.publishName || !runId) return "";
  return readTournamentTokens()[runId] || "";
}

function saveTournamentResumeToken(runId, token) {
  try {
    const tokens = readTournamentTokens();
    tokens[runId] = token;
    localStorage.setItem(TOURNAMENT_TOKEN_KEY, JSON.stringify(tokens));
  } catch {
    log("error", "復帰トークンをこのブラウザに保存できませんでした。");
  }
}

function removeTournamentResumeToken(runId) {
  if (!runId) return;
  try {
    const tokens = readTournamentTokens();
    delete tokens[runId];
    localStorage.setItem(TOURNAMENT_TOKEN_KEY, JSON.stringify(tokens));
  } catch {}
}

function readRoomResumeTokens() {
  try {
    return JSON.parse(sessionStorage.getItem(ROOM_SESSION_TOKEN_KEY) || "{}") || {};
  } catch {
    return {};
  }
}

function roomResumeToken(roomId) {
  return roomId ? readRoomResumeTokens()[roomId] || "" : "";
}

function saveRoomResumeToken(roomId, token) {
  try {
    const tokens = readRoomResumeTokens();
    tokens[roomId] = token;
    sessionStorage.setItem(ROOM_SESSION_TOKEN_KEY, JSON.stringify(tokens));
  } catch {
    log("error", "対戦復帰トークンをこのブラウザに保存できませんでした。");
  }
}

function removeRoomResumeToken(roomId) {
  if (!roomId) return;
  try {
    const tokens = readRoomResumeTokens();
    delete tokens[roomId];
    sessionStorage.setItem(ROOM_SESSION_TOKEN_KEY, JSON.stringify(tokens));
  } catch {}
}

function registerForTournament() {
  if (!state.roomJoined || !isTournamentRoom()) return;
  if (!state.publishName) {
    log("system", "大会に参加するには、メニューで「名前を公開」をオンにしてください。");
    renderAll();
    return;
  }
  ensureName();
  const resumeToken = tournamentResumeToken(state.tournament?.run_id);
  send({
    type: "tournament_register",
    ...(resumeToken ? { resume_token: resumeToken } : {}),
  });
}

function withdrawFromTournament() {
  if (!state.tournamentParticipantId) return;
  send({ type: "tournament_withdraw" });
}

function readyForTournamentMatch(matchId) {
  if (!matchId) return;
  send({ type: "tournament_match_ready", match_id: matchId });
}

function startFlow(flow) {
  if (!state.connected || !state.ws || state.ws.readyState !== WebSocket.OPEN) {
    log("error", "サーバーへ接続してから入室してください。");
    renderAll();
    return;
  }
  if (!isRoomSelectable(state.selectedRoomKey)) {
    const message = isRoomFull(state.selectedRoomKey)
      ? "選んだ部屋は満員です。別の部屋を選んでください。"
      : `${currentRoomId()} は接続先サーバーにまだありません。サーバー反映後に選べます。`;
    log("error", message);
    renderAll();
    return;
  }
  ensureName();
  state.pendingFlow = flow;
  state.sampleLoadedForFlow = false;
  state.cpuRequestedForFlow = false;
  state.startRequestedForFlow = false;
  state.players = [];
  state.roomRosterInitialized = false;
  state.appMode = "room";
  send({ type: "set_name", name: state.playerName });
  const resumeToken = roomResumeToken(currentRoomId());
  send({
    type: "join_room",
    room_id: currentRoomId(),
    ...(resumeToken ? { resume_token: resumeToken } : {}),
  });
  renderAll();
}

function continuePendingFlowAfterJoin() {
  if (!state.pendingFlow) return;
  if (state.pendingFlow === "enter") {
    if (CONFIG.features.registration) loadRegisteredNumbersForCurrentRoom();
    state.pendingFlow = null;
    return;
  }
  if (state.pendingFlow !== "watch") {
    loadRegisteredNumbersForCurrentRoom();
    if (!state.isWaiting) {
      state.isWaiting = true;
      send({ type: "change_status", status: "waiting" });
    }
  }
}

function continuePendingFlowAfterRegistration() {
  if (state.pendingFlow === "practice") {
    if (!state.currentRoomHasCpu && !state.cpuRequestedForFlow) {
      state.cpuRequestedForFlow = true;
      addCpu();
      return;
    }
    if (!state.startRequestedForFlow) {
      state.startRequestedForFlow = true;
      setTimeout(startGame, 350);
    }
  }
}

function continuePendingFlowAfterCpuStatus() {
  if (state.pendingFlow === "practice" && state.sampleLoadedForFlow && state.currentRoomHasCpu && !state.startRequestedForFlow) {
    state.startRequestedForFlow = true;
    setTimeout(startGame, 350);
  }
}

function ensureName() {
  const typed = el.nameInput.value.trim().slice(0, 24);
  state.playerName = typed || randomName();
  el.nameInput.value = state.playerName;
  persistCurrentName();
}

function showCampaignResult(msg) {
  if (!CONFIG.features.campaign) return;
  const recorded = msg.status === "recorded";
  el.campaignResultTitle.textContent = recorded
    ? "今週の勝利を記録しました！"
    : "勝利記録を保存できませんでした";
  el.campaignResultMessage.textContent = recorded
    ? `「${msg.player_name}」で今週${msg.player_wins}勝、みんなで${msg.total_wins}/${msg.goal}勝です。`
    : msg.message || "時間をおいて、キャンペーンページをご確認ください。";

  const campaignUrl = msg.campaign_url || "./campaign.html";
  el.campaignResultPageLink.href = campaignUrl;
  el.campaignShareBtn.classList.toggle("hidden", !recorded);

  if (recorded) {
    const shareText = `「${msg.player_name}」でゴールドCPUに勝利！ 今週${msg.player_wins}勝、みんなで${msg.total_wins}/${msg.goal}勝。 #素数大富豪NEO`;
    const params = new URLSearchParams({
      text: shareText,
      url: CONFIG.shareUrl,
    });
    el.campaignShareBtn.href = `https://twitter.com/intent/tweet?${params.toString()}`;
  } else {
    el.campaignShareBtn.removeAttribute("href");
  }

  if (typeof el.campaignResultDialog.showModal === "function") {
    if (!el.campaignResultDialog.open) el.campaignResultDialog.showModal();
  } else {
    el.campaignResultDialog.setAttribute("open", "");
  }
}

function closeCampaignResult() {
  if (typeof el.campaignResultDialog.close === "function") {
    el.campaignResultDialog.close();
  } else {
    el.campaignResultDialog.removeAttribute("open");
  }
}

function setRandomNameIfEmpty() {
  if (!el.nameInput.value.trim()) el.nameInput.placeholder = `例: ${randomSushiName()}`;
}

function setRandomName() {
  el.nameInput.value = randomName();
  persistCurrentName();
  if (el.recruitmentName) el.recruitmentName.value = state.playerName;
}

function initializeRecruitmentForm() {
  if (!CONFIG.features.recruitment || !el.recruitmentForm) return;
  el.recruitmentName.value = el.nameInput.value.trim();
  setDefaultRecruitmentTime();
  updateRecruitmentTimeBounds();
}

function recruitmentOwnerToken() {
  const storageKey = RECRUITMENT_OWNER_KEY;
  const storage = localStorage;
  try {
    const saved = storage.getItem(storageKey);
    if (saved && saved.length >= 32) return saved;
  } catch {}
  if (!state.recruitmentOwnerToken) {
    const bytes = new Uint8Array(32);
    crypto.getRandomValues(bytes);
    state.recruitmentOwnerToken = Array.from(
      bytes,
      (value) => value.toString(16).padStart(2, "0"),
    ).join("");
  }
  try {
    storage.setItem(storageKey, state.recruitmentOwnerToken);
  } catch {}
  return state.recruitmentOwnerToken;
}

function requestRecruitments() {
  if (!CONFIG.features.recruitment || !state.connected) return;
  send({ type: "get_recruitments", owner_token: recruitmentOwnerToken() });
}

function createRecruitment(event) {
  event.preventDefault();
  if (!CONFIG.features.recruitment || state.recruitmentSubmitPending) return;
  if (!state.publishName) {
    setRecruitmentStatus("募集を投稿するには「名前を公開」をオンにしてください。", "error");
    return;
  }
  const name = el.recruitmentName.value.trim().slice(0, 24);
  const scheduledAt = new Date(el.recruitmentTime.value);
  const now = new Date();
  if (!name) {
    setRecruitmentStatus("名前を入力してください。", "error");
    return;
  }
  if (Number.isNaN(scheduledAt.getTime()) || scheduledAt <= now) {
    setRecruitmentStatus("現在より後の集合時間を選んでください。", "error");
    return;
  }
  if (scheduledAt.getTime() > now.getTime() + 24 * 60 * 60 * 1000) {
    setRecruitmentStatus("集合時間は24時間以内にしてください。", "error");
    return;
  }
  state.recruitmentSubmitPending = true;
  setRecruitmentStatus("投稿しています…", "");
  send({
    type: "create_recruitment",
    owner_token: recruitmentOwnerToken(),
    name,
    rule_key: el.recruitmentRule.value,
    scheduled_at: scheduledAt.toISOString(),
  });
  renderRecruitments();
}

function deleteRecruitment(recruitmentId) {
  if (!recruitmentId || !state.connected) return;
  send({
    type: "delete_recruitment",
    owner_token: recruitmentOwnerToken(),
    recruitment_id: recruitmentId,
  });
}

function setDefaultRecruitmentTime() {
  if (!el.recruitmentTime) return;
  const date = new Date(Date.now() + 60 * 60 * 1000);
  date.setSeconds(0, 0);
  date.setMinutes(Math.ceil(date.getMinutes() / 30) * 30);
  el.recruitmentTime.value = localDatetimeValue(date);
}

function updateRecruitmentTimeBounds() {
  if (!el.recruitmentTime) return;
  const now = new Date();
  el.recruitmentTime.min = localDatetimeValue(new Date(now.getTime() + 60 * 1000));
  el.recruitmentTime.max = localDatetimeValue(new Date(now.getTime() + (24 * 60 - 1) * 60 * 1000));
}

function localDatetimeValue(date) {
  const pad = (value) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
    + `T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function setRecruitmentStatus(message, tone = "") {
  if (!el.recruitmentStatus) return;
  el.recruitmentStatus.textContent = message;
  el.recruitmentStatus.classList.toggle("hidden", !message);
  el.recruitmentStatus.classList.toggle("success", tone === "success");
  el.recruitmentStatus.classList.toggle("error", tone === "error");
}

function randomName() {
  return `プレイヤー${Math.floor(1000 + Math.random() * 9000)}`;
}

function randomSushiName() {
  const sushiNames = [
    "マグロ",
    "サーモン",
    "イカ",
    "エビ",
    "タマゴ",
    "アナゴ",
    "イクラ",
    "ホタテ",
    "ハマチ",
    "ネギトロ",
    "カンパチ",
    "ブリ",
  ];
  return sushiNames[Math.floor(Math.random() * sushiNames.length)];
}

function leaveRoom() {
  const pairing = state.tournament?.current_match;
  const assignedTournamentMatch = Boolean(
    isTournamentRoom()
    && pairing
    && [pairing.player1_id, pairing.player2_id].includes(state.tournamentParticipantId)
    && ["called", "playing"].includes(pairing.status)
  );
  const activePlayerLeaving = state.roomState === "playing" && state.isWaiting;
  if (activePlayerLeaving || (assignedTournamentMatch && state.tournament?.pairing_mode !== "flexible")) {
    const message = activePlayerLeaving
      ? "対戦中に退室すると負けになります。それでも退室しますか？"
      : "対戦の呼び出し中に退室すると不戦敗になります。それでも退室しますか？";
    if (!window.confirm(message)) return;
  }
  send({ type: "leave_room" });
  resetRoomView();
}

function resetRoomView() {
  state.roomJoined = false;
  state.roomState = "waiting";
  state.appMode = "setup";
  state.isWaiting = false;
  state.pendingFlow = null;
  clearStartGameRequest();
  state.turnAlternationEnabled = false;
  state.turnAlternationFirst = "random";
  state.turnAlternationSeries = null;
  state.cpuChooserOpen = false;
  state.selectedCpuKey = "";
  state.players = [];
  state.roomRosterInitialized = false;
  state.hand = [];
  state.currentTurn = "";
  state.fieldCards = [];
  state.fieldNumber = "";
  state.revolution = false;
  state.deckCount = "-";
  state.currentRoomHasCpu = false;
  state.handCounts = [];
  state.firstPlayerId = null;
  state.turnOrderIds = [];
  clearTurnClock();
  state.tournamentView = "list";
  state.tournamentLobbyUnreadCount = 0;
  state.tournamentMatchUnreadCount = 0;
  state.tournamentObservedMatchId = null;
  state.tournamentObservedMatch = null;
  clearFlowPreview(false);
  clearSelection();
  renderAll();
}

function toggleReady() {
  if (state.roomState === "playing") return;
  state.isWaiting = !state.isWaiting;
  send({ type: "change_status", status: state.isWaiting ? "waiting" : "watching" });
  if (!state.isWaiting) {
    state.hand = [];
    clearSelection();
  }
  renderAll();
}

function addCpu(cpuKey = "") {
  const profiles = state.roomCpuProfiles[currentRoomId()] || [];
  const selected = profiles.find((profile) => profile.key === cpuKey) || profiles[0];
  if (!selected) {
    log("error", "この部屋で選べるCPUがありません。");
    return;
  }
  send({ type: "add_cpu", cpu_key: selected.key });
}

function removeCpu() {
  send({ type: "remove_cpu" });
}

function toggleCpu() {
  if (state.roomState === "playing") return;
  if (state.currentRoomHasCpu) {
    state.cpuChooserOpen = false;
    removeCpu();
  } else {
    state.cpuChooserOpen = !state.cpuChooserOpen;
    renderCpuChooser();
  }
}

function selectCpuProfile() {
  state.selectedCpuKey = el.cpuProfileSelect.value;
  renderCpuChooser();
}

function closeCpuChooser() {
  state.cpuChooserOpen = false;
  renderCpuChooser();
}

function confirmCpuSelection() {
  const cpuKey = el.cpuProfileSelect.value || state.selectedCpuKey;
  state.selectedCpuKey = cpuKey;
  state.cpuChooserOpen = false;
  addCpu(cpuKey);
  renderCpuChooser();
}

function isContinuingTurnAlternationSeries(participants) {
  const seriesIds = state.turnAlternationSeries?.participant_ids;
  if (!Array.isArray(seriesIds) || seriesIds.length !== 2) return false;
  const participantIds = participants.map((player) => player.id);
  return (
    participantIds.length === 2
    && seriesIds.includes(state.playerId)
    && seriesIds.every((playerId) => participantIds.includes(playerId))
  );
}

function startGame() {
  const participants = state.players.filter((player) => player.status === "waiting");
  const participantCount = participants.length;
  const continuingSeries = isContinuingTurnAlternationSeries(participants);
  const alternate = Boolean(
    CONFIG.features.turnAlternation
    && !state.roomRuleDetails[currentRoomId()]?.multiplayer_enabled
    && (state.turnAlternationEnabled || continuingSeries)
    && participantCount === 2
  );
  send({
    type: "start_game",
    ...(CONFIG.features.turnAlternation ? {
      turn_order: {
        alternate,
        first: state.turnAlternationFirst,
      },
    } : {}),
  });
}

function endTurnAlternationSeries() {
  const series = state.turnAlternationSeries;
  if (
    !series
    || state.roomState === "playing"
    || state.startGameRequest
    || !series.participant_ids?.includes(state.playerId)
  ) return;
  send({ type: "end_turn_alternation_series" });
  if (el.endTurnAlternationSeriesBtn) el.endTurnAlternationSeriesBtn.disabled = true;
}

function clearStartGameRequest() {
  state.startGameRequest = null;
  state.startGameRequestActionPending = false;
  if (el.startGameApprovalDialog?.open) el.startGameApprovalDialog.close();
}

function startGameRequestSeconds() {
  const expiresAtMs = parseClockTime(state.startGameRequest?.expires_at);
  if (expiresAtMs === null) return 0;
  return Math.max(0, Math.ceil((expiresAtMs - (Date.now() + state.serverOffsetMs)) / 1000));
}

function startGameRequestTurnText(request) {
  if (request?.continuation && request.effective_first_player_name) {
    return `前局と交互になるため、次局は${request.effective_first_player_name}が先手です。`;
  }
  if (request?.first === "random") {
    return "初回の先手は、承認後にランダムで決まります。";
  }
  if (request?.effective_first_player_name) {
    return `初回は${request.effective_first_player_name}が先手です。`;
  }
  return "初回の先手を確認できませんでした。";
}

function renderTurnOrderSettings() {
  if (!el.turnOrderSettings || !CONFIG.features.turnAlternation) return;
  const tournamentRoom = isTournamentRoom();
  const multiplayerRoom = !!state.roomRuleDetails[currentRoomId()]?.multiplayer_enabled;
  const participants = state.players.filter((player) => player.status === "waiting");
  const twoPlayerGame = participants.length === 2;
  const pending = Boolean(state.startGameRequest);
  const series = state.turnAlternationSeries;
  const continuingSeries = isContinuingTurnAlternationSeries(participants);
  const controlsEnabled = (
    state.roomJoined
    && state.roomState !== "playing"
    && state.isWaiting
    && twoPlayerGame
    && !pending
    && !tournamentRoom
    && !multiplayerRoom
  );
  el.turnOrderSettings.classList.toggle("hidden", tournamentRoom || multiplayerRoom);
  el.turnAlternationToggle.checked = state.turnAlternationEnabled || continuingSeries;
  el.turnAlternationToggle.disabled = !controlsEnabled || continuingSeries;
  el.turnAlternationFirstSelect.value = state.turnAlternationFirst;
  el.turnAlternationFirstSelect.disabled = (
    !controlsEnabled
    || continuingSeries
    || !state.turnAlternationEnabled
  );

  const canEndSeries = Boolean(
    series
    && series.game_count > 0
    && series.participant_ids?.includes(state.playerId)
    && state.roomState !== "playing"
    && !pending
  );
  if (el.turnAlternationSeriesPanel) {
    el.turnAlternationSeriesPanel.classList.toggle("hidden", !canEndSeries);
  }
  if (el.turnAlternationSeriesText && canEndSeries) {
    const result = (series.participants || [])
      .map((participant) => `${participant.name} ${participant.wins}勝${participant.losses}敗`)
      .join(" / ");
    el.turnAlternationSeriesText.textContent = `交互対戦 ${series.game_count}局：${result}`;
  }
  if (el.endTurnAlternationSeriesBtn) {
    el.endTurnAlternationSeriesBtn.disabled = !canEndSeries;
  }

  if (continuingSeries) {
    el.turnAlternationNote.textContent = "交互対戦中です。どちらのプレイヤーも承認なしで次局を開始できます。";
  } else if (!twoPlayerGame) {
    el.turnAlternationNote.textContent = "2人対戦で使えます。1人プレイではこの設定を使用しません。";
  } else if (participants.some((player) => player.is_cpu)) {
    el.turnAlternationNote.textContent = "CPU戦では承認なしで開始し、同じ相手なら先手を交代します。";
  } else {
    el.turnAlternationNote.textContent = "対人戦は初回だけ相手の承認が必要です。以後の再戦はどちらからでも開始できます。";
  }
  renderStartGameRequest();
}

function renderStartGameRequest() {
  if (!el.startRequestPanel || !CONFIG.features.turnAlternation) return;
  const request = state.startGameRequest;
  const seconds = request ? startGameRequestSeconds() : 0;
  el.startRequestPanel.classList.toggle("hidden", !request);
  if (!request) {
    if (el.startGameApprovalDialog?.open) el.startGameApprovalDialog.close();
    return;
  }

  const waitingText = request.role === "requester"
    ? `${request.opponent_name}の承認待ち（残り${seconds}秒）`
    : `${request.requester_name}から開始申請が届いています（残り${seconds}秒）`;
  el.startRequestText.textContent = waitingText;
  el.cancelStartRequestBtn.classList.toggle("hidden", request.role !== "requester");
  el.cancelStartRequestBtn.disabled = state.startGameRequestActionPending || seconds <= 0;

  if (request.role !== "opponent") {
    if (el.startGameApprovalDialog?.open) el.startGameApprovalDialog.close();
    return;
  }
  el.startGameApprovalText.textContent = `${request.requester_name}から「手番交互」での対戦開始申請が届きました。${startGameRequestTurnText(request)}`;
  el.startGameApprovalCountdown.textContent = `承認期限まで残り${seconds}秒`;
  el.approveStartGameBtn.disabled = state.startGameRequestActionPending || seconds <= 0;
  el.rejectStartGameBtn.disabled = state.startGameRequestActionPending || seconds <= 0;
  if (!el.startGameApprovalDialog.open && typeof el.startGameApprovalDialog.showModal === "function") {
    el.startGameApprovalDialog.showModal();
  }
}

function cancelStartGameRequest() {
  const request = state.startGameRequest;
  if (!request || request.role !== "requester" || state.startGameRequestActionPending) return;
  state.startGameRequestActionPending = true;
  send({ type: "cancel_start_game_request", request_id: request.request_id });
  renderStartGameRequest();
}

function respondToStartGameRequest(approved) {
  const request = state.startGameRequest;
  if (!request || request.role !== "opponent" || state.startGameRequestActionPending) return;
  state.startGameRequestActionPending = true;
  send({
    type: "respond_start_game_request",
    request_id: request.request_id,
    approved: approved === true,
  });
  renderStartGameRequest();
}

function loadRegisteredNumbersForCurrentRoom() {
  const groupKey = registeredCustomizationGroupKey();
  const customization = currentRegisteredCustomization(groupKey);
  if (!el.saveCustomizationToggle || !hasSavedRegisteredCustomization(groupKey)) {
    loadSample();
    return;
  }
  el.primeText.value = customization.prime_text;
  el.compositeText.value = customization.composite_text;
  state.pendingRegistrationRequest = {
    kind: "restore",
    groupKey,
    primeText: customization.prime_text,
    compositeText: customization.composite_text,
  };
  send({
    type: "set_registered_numbers",
    prime_text: customization.prime_text,
    composite_text: customization.composite_text,
  });
  el.registerStatus.textContent = "保存したカスタマイズを読み込み中...";
}

function loadSample() {
  const selected = el.sampleSelect.value || currentRoomOption().defaultSampleKey || CONFIG.defaultSampleKey;
  state.pendingRegistrationRequest = {
    kind: "sample",
    groupKey: registeredCustomizationGroupKey(),
    sampleKey: selected,
  };
  send({ type: "load_sample_registered_primes", sample_key: selected });
  el.registerStatus.textContent = "サンプル読み込み中...";
}

function saveRegisteredNumbers() {
  const primeText = el.primeText.value;
  const compositeText = el.compositeText.value;
  state.pendingRegistrationRequest = {
    kind: "manual",
    groupKey: registeredCustomizationGroupKey(),
    primeText,
    compositeText,
  };
  send({
    type: "set_registered_numbers",
    prime_text: primeText,
    composite_text: compositeText,
  });
  el.registerStatus.textContent = "登録中...";
}

function renderRegisteredStatus(msg) {
  const request = state.pendingRegistrationRequest;
  state.pendingRegistrationRequest = null;
  if (msg.sample_key) el.sampleSelect.value = msg.sample_key;
  if (msg.sample_prime_text) el.primeText.value = msg.sample_prime_text;
  if (msg.sample_composite_text) el.compositeText.value = msg.sample_composite_text;
  if (Array.isArray(msg.prime_values) || Array.isArray(msg.composite_values)) {
    state.registeredPrimeValues = new Set((msg.prime_values || []).map((value) => String(value)));
    state.registeredCompositeValues = new Set((msg.composite_values || []).map((value) => String(value)));
  } else {
    rebuildRegisteredValueSets();
  }
  const primeCount = msg.prime_count ?? msg.count ?? 0;
  const compositeCount = msg.composite_count ?? 0;
  const errorCount = (msg.prime_errors || msg.errors || []).length + (msg.composite_errors || []).length;
  const groupKey = request?.groupKey || registeredCustomizationGroupKey();
  const primeText = typeof msg.sample_prime_text === "string"
    ? msg.sample_prime_text
    : request?.primeText ?? el.primeText.value;
  const compositeText = typeof msg.sample_composite_text === "string"
    ? msg.sample_composite_text
    : request?.compositeText ?? el.compositeText.value;
  const customizationSaved = rememberAcceptedRegistration(groupKey, primeText, compositeText);
  const saveStatus = customizationSaved === true
    ? " / カスタマイズ保存済み"
    : customizationSaved === false
      ? " / ブラウザ保存失敗"
      : "";
  const countStatus = errorCount
    ? `素数 ${primeCount} / 合成数 ${compositeCount} / エラー ${errorCount}`
    : `素数 ${primeCount} / 合成数 ${compositeCount}`;
  el.registerStatus.textContent = `${countStatus}${saveStatus}`;
  renderRegisteredCustomization();
  renderSelection();
  scheduleAssist();
}

function renderSampleOptions() {
  const current = el.sampleSelect.value || currentRoomOption().defaultSampleKey || CONFIG.defaultSampleKey;
  const limit = state.roomRegisteredNumberLimits[currentRoomId()];
  const availableOptions = state.sampleOptions.filter((option) => (
    !Number.isFinite(limit)
    || !Number.isFinite(option.total_count)
    || option.total_count <= limit
  ));
  el.sampleSelect.innerHTML = "";
  availableOptions.forEach((option) => {
    const opt = document.createElement("option");
    opt.value = option.key;
    opt.textContent = readableSampleLabel(option);
    el.sampleSelect.appendChild(opt);
  });
  if ([...el.sampleSelect.options].some((option) => option.value === current)) {
    el.sampleSelect.value = current;
  }
}

function readableSampleLabel(option) {
  const labels = {
    sashimi2024: "おすすめセット",
    tournament_order: "大会風セット",
    gold_prime_table: "ゴールド素数表",
    silver_prime_table: "シルバー素数表",
  };
  const label = labels[option.key] || option.label || option.key;
  return Number.isFinite(option.total_count)
    ? `${label}（${option.total_count}件）`
    : label;
}

function renderPlayers(players, waitingCount) {
  state.players = players;
  const multiplayer = !!state.roomRuleDetails[currentRoomId()]?.multiplayer_enabled;
  el.playerList.closest(".status-list").classList.toggle("multiplayer", multiplayer);
  el.playerList.previousElementSibling.textContent = multiplayer && state.roomState === "playing" ? "手番順" : "参加";
  const self = players.find((player) => player.id === state.playerId);
  if (self) state.isWaiting = self.status === "waiting";
  const participants = players
    .filter((player) => player.status === "waiting")
    .sort((a, b) => state.roomState === "playing" && state.roomRuleDetails[currentRoomId()]?.multiplayer_enabled
      ? (state.turnOrderIds || []).indexOf(a.id) - (state.turnOrderIds || []).indexOf(b.id)
      : 0)
    .map(playerLabel);
  const watchers = players
    .filter((player) => player.status !== "waiting")
    .map(playerLabel);
  el.playerList.textContent = participants.length ? participants.join(state.roomState === "playing" && state.roomRuleDetails[currentRoomId()]?.multiplayer_enabled ? " → " : "、") : "なし";
  el.watcherList.textContent = watchers.length ? watchers.join("、") : "なし";
  el.playerList.title = participants.join("、");
  el.watcherList.title = watchers.join("、");
  if (waitingCount !== null) {
    const canStart = state.isWaiting && waitingCount >= 1 && waitingCount <= (state.roomRuleDetails[currentRoomId()]?.max_players || 2);
    el.startBtn.disabled = !canStart;
  }
}

function detectPlayerJoined(nextPlayers) {
  const previousIds = new Set(state.players.map((player) => player.id));
  const otherHumanJoined = state.roomJoined
    && state.roomRosterInitialized
    && nextPlayers.some((player) => (
      player.id
      && player.id !== state.playerId
      && !player.is_cpu
      && !previousIds.has(player.id)
    ));

  state.roomRosterInitialized = true;
  if (otherHumanJoined) playPlayerJoinedSound();
}

function playerLabel(player) {
  const name = player.name || (player.is_cpu ? "CPU" : "プレイヤー");
  if (player.id === state.playerId) return `${name}（自分）`;
  if (player.is_cpu) return player.name || "CPU";
  return name;
}

function renderField(msg) {
  state.deckCount = String(msg.deck_count ?? "-");
  state.fieldNumber = msg.field_number == null ? "" : String(msg.field_number);
  state.revolution = Boolean(msg.revolution);
  state.fieldCards = msg.field || [];
  state.handCounts = msg.hand_counts || [];
  if (state.fieldCards.length) clearFlowPreview(false);
  el.deckCount.textContent = state.deckCount;
  renderFieldCards();
  renderHandMetrics();
}

function renderFieldCards() {
  const field = state.fieldCards.length ? state.fieldCards : state.flowPreviewCards;
  const isPreview = !state.fieldCards.length && state.flowPreviewCards.length;
  el.fieldCards.innerHTML = "";
  el.fieldNumber.textContent = isPreview
    ? displayFieldNumber(state.flowPreviewNumber)
    : displayFieldNumber(state.fieldNumber);
  let countLabel = document.getElementById("fieldDisplayCount");
  if (!countLabel) {
    countLabel = document.createElement("span");
    countLabel.id = "fieldDisplayCount";
    countLabel.className = "field-display-count";
    el.fieldNumber.after(countLabel);
  }
  countLabel.textContent = field.length ? `（${field.length}枚）` : "";
  el.fieldZone.classList.toggle("revolution", state.revolution);
  if (!field.length) {
    setCardRowColumns(el.fieldCards, 1);
    el.fieldCards.textContent = "まだ何も出ていません";
    el.fieldCards.classList.add("empty");
    el.fieldCards.classList.remove("flow-preview");
  } else {
    setCardRowColumns(el.fieldCards, field.length);
    el.fieldCards.classList.remove("empty");
    el.fieldCards.classList.toggle("flow-preview", isPreview);
    field.forEach((card) => el.fieldCards.appendChild(cardButton(card, { staticOnly: true, field: true })));
  }
}

function displayFieldNumber(number) {
  if (number === "X") return "∞";
  return number === "" || number == null ? "なし" : String(number);
}

function showFlowPreview(cards, number = "") {
  if (!cards.length) return;
  state.flowPreviewCards = cards;
  state.flowPreviewNumber = number == null ? "" : String(number);
  if (state.flowPreviewTimer) clearTimeout(state.flowPreviewTimer);
  renderFieldCards();
  state.flowPreviewTimer = setTimeout(() => clearFlowPreview(true), 1100);
}

function clearFlowPreview(shouldRender = true) {
  if (state.flowPreviewTimer) clearTimeout(state.flowPreviewTimer);
  state.flowPreviewTimer = null;
  state.flowPreviewCards = [];
  state.flowPreviewNumber = "";
  if (shouldRender) renderFieldCards();
}

function renderHandMetrics() {
  if (state.roomState === "playing" && !state.isWaiting) {
    const spectatorCounts = spectatorHandCounts();
    renderSpectatorHandMetric(el.myHandMetric, el.myHandLabel, el.myHandCount, "先手", spectatorCounts[0]);
    renderSpectatorHandMetric(el.opponentMetric, el.opponentLabel, el.opponentCounts, "後手", spectatorCounts[1]);
    if (state.roomRuleDetails[currentRoomId()]?.multiplayer_enabled) {
      renderSpectatorHandMetric(el.myHandMetric, el.myHandLabel, el.myHandCount, "先手", spectatorCounts[0]);
      el.opponentLabel.textContent = "他の対戦者";
      renderOpponentCounts(spectatorCounts.slice(1), { excludeSelf: false });
    }
    return;
  }

  el.myHandLabel.textContent = "手札";
  el.myHandCount.textContent = String(state.hand.length);
  el.myHandMetric.title = `自分の手札: ${state.hand.length}枚`;
  el.myHandMetric.setAttribute("aria-label", `自分の手札 ${state.hand.length}枚`);

  el.opponentLabel.textContent = "相手";
  renderOpponentCounts(state.handCounts);
}

function spectatorHandCounts() {
  if (!state.firstPlayerId) return state.handCounts;
  const firstIndex = state.handCounts.findIndex((item) => item.id === state.firstPlayerId);
  if (firstIndex < 0) return state.handCounts;
  const first = state.handCounts[firstIndex];
  return [first, ...state.handCounts.filter((_, index) => index !== firstIndex)];
}

function renderSpectatorHandMetric(metric, label, count, side, player) {
  const playerName = player?.name || "";
  label.textContent = playerName ? `${side} ${playerName}` : side;
  count.textContent = player ? String(player.count) : "-";
  const description = player
    ? `${side} ${playerName}の手札: ${player.count}枚`
    : `${side}: プレイヤーなし`;
  metric.title = description;
  metric.setAttribute("aria-label", description);
}

function renderOpponentCounts(handCounts, { excludeSelf = true } = {}) {
  const opponents = handCounts.filter((item) => !excludeSelf || (
    state.playerId && item.id
      ? item.id !== state.playerId
      : item.name !== state.playerName
  ));
  if (!opponents.length) {
    el.opponentCounts.textContent = "-";
    el.opponentCounts.title = "";
    el.opponentMetric.title = "相手の手札: 未確定";
    el.opponentMetric.setAttribute("aria-label", "相手の手札 未確定");
    return;
  }
  el.opponentCounts.textContent = opponents.map((item) => item.count).join("/");
  el.opponentCounts.title = opponents.map((item) => `${item.name}: ${item.count}`).join(" / ");
  const description = opponents.map((item) => `${item.name}の手札 ${item.count}枚`).join("、");
  el.opponentMetric.title = description;
  el.opponentMetric.setAttribute("aria-label", description);
}

function parseClockTime(value) {
  const parsed = Date.parse(value || "");
  return Number.isFinite(parsed) ? parsed : null;
}

function syncServerClock(serverNow) {
  const serverNowMs = parseClockTime(serverNow);
  if (serverNowMs !== null) state.serverOffsetMs = serverNowMs - Date.now();
}

function syncTurnClock(message) {
  syncServerClock(message?.server_now);
  if (!message || !Object.prototype.hasOwnProperty.call(message, "turn_started_at")) return;
  state.turnSeq = message.turn_seq ?? null;
  state.turnStartedAtMs = parseClockTime(message.turn_started_at);
  state.turnDeadlineAtMs = parseClockTime(message.turn_deadline_at);
  state.turnTimeLimitSeconds = message.turn_time_limit_seconds == null
    ? null
    : Number(message.turn_time_limit_seconds);
  state.turnTimeoutEnabled = message.turn_timeout_enabled === true;
  renderTurnClock();
}

function clearTurnClock() {
  turnSoundClock = null;
  state.turnSeq = null;
  state.turnStartedAtMs = null;
  state.turnDeadlineAtMs = null;
  state.turnTimeLimitSeconds = null;
  state.turnTimeoutEnabled = false;
  renderTurnClock();
}

function clockSnapshot(source) {
  const startedAtMs = Number.isFinite(source?.turnStartedAtMs)
    ? source.turnStartedAtMs
    : parseClockTime(source?.turn_started_at);
  const deadlineAtMs = Number.isFinite(source?.turnDeadlineAtMs)
    ? source.turnDeadlineAtMs
    : parseClockTime(source?.turn_deadline_at);
  const timeoutEnabled = source?.turnTimeoutEnabled === true || source?.turn_timeout_enabled === true;
  if (startedAtMs === null) return null;
  const serverNowMs = Date.now() + state.serverOffsetMs;
  if (timeoutEnabled && deadlineAtMs !== null) {
    return {
      label: "残り",
      seconds: Math.max(0, Math.ceil((deadlineAtMs - serverNowMs) / 1000)),
      timed: true,
    };
  }
  return {
    label: "経過",
    seconds: Math.max(0, Math.floor((serverNowMs - startedAtMs) / 1000)),
    timed: false,
  };
}

function formatTurnClock(seconds) {
  const total = Math.max(0, Math.trunc(seconds));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

function renderTurnClock() {
  const snapshot = state.roomState === "playing" ? clockSnapshot(state) : null;
  notifyTurnClock(snapshot);
  if (el.turnClockMetric && el.turnClockLabel && el.turnClockValue) {
    el.turnClockLabel.textContent = snapshot?.label || "時間";
    el.turnClockValue.textContent = snapshot ? formatTurnClock(snapshot.seconds) : "--";
    const warning = Boolean(snapshot?.timed && snapshot.seconds <= 20 && snapshot.seconds > 10);
    const danger = Boolean(snapshot?.timed && snapshot.seconds <= 10);
    const urgent = Boolean(snapshot?.timed && snapshot.seconds <= 5);
    el.turnClockMetric.classList.toggle("warning", warning);
    el.turnClockMetric.classList.toggle("danger", danger);
    el.turnClockMetric.classList.toggle("urgent", urgent);
    el.turnClockMetric.classList.toggle("count-up", Boolean(snapshot && !snapshot.timed));
    const description = snapshot
      ? `${snapshot.timed ? "手番の残り時間" : "手番の経過時間"} ${formatTurnClock(snapshot.seconds)}`
      : "手番時間 未設定";
    el.turnClockMetric.title = description;
    el.turnClockMetric.setAttribute("aria-label", description);
  }
  if (el.turnBadge) {
    el.turnBadge.classList.toggle("clock-warning", Boolean(snapshot?.timed && snapshot.seconds <= 20 && snapshot.seconds > 10));
    el.turnBadge.classList.toggle("clock-danger", Boolean(snapshot?.timed && snapshot.seconds <= 10));
    el.turnBadge.classList.toggle("clock-urgent", Boolean(snapshot?.timed && snapshot.seconds <= 5));
  }
  renderTournamentSpectatorTurnClock();
}

function notifyTurnClock(snapshot) {
  if (!snapshot?.timed || !state.connected || !state.roomJoined || !state.isWaiting || !isMyTurn()) {
    turnSoundClock = null;
    return;
  }
  const key = `${currentRoomId()}:${state.turnSeq}:${state.turnStartedAtMs}:${state.turnDeadlineAtMs}`;
  if (turnSoundClock?.key !== key) {
    // 初回同期・途中復帰では、既に過ぎた通知をまとめて鳴らさない。
    turnSoundClock = { key, seconds: snapshot.seconds, notified: new Set() };
    return;
  }
  const previousSeconds = turnSoundClock.seconds;
  turnSoundClock.seconds = snapshot.seconds;
  for (const threshold of [20, 10]) {
    if (previousSeconds > threshold && snapshot.seconds <= threshold && !turnSoundClock.notified.has(threshold)) {
      turnSoundClock.notified.add(threshold);
      // 非表示タブ等で大幅に遅れた通知は再生せず、0秒では確定通知を待つ。
      if (snapshot.seconds > 0 && snapshot.seconds >= threshold - 2) {
        playEffectSound(getTurnEffectAudio("turn-warning"), () => (
          turnSoundClock?.key === key && isMyTurn() && state.connected
          && clockSnapshot(state)?.seconds > 0
        ));
      }
    }
  }
}

function renderTournamentSpectatorTurnClock() {
  if (!el.tournamentSpectatorTurn) return;
  const activeMatches = state.tournament?.active_matches || [];
  const selected = state.tournamentObservedMatch
    || activeMatches.find((match) => match.match_id === state.tournamentObservedMatchId)
    || null;
  if (!selected) return;
  if (selected.winner_name) {
    el.tournamentSpectatorTurn.textContent = `勝者 ${selected.winner_name}`;
    return;
  }
  if (!selected.current_turn) {
    el.tournamentSpectatorTurn.textContent = "開始待ち";
    return;
  }
  const snapshot = selected.status === "playing" ? clockSnapshot(selected) : null;
  const clockText = snapshot ? ` · ${snapshot.label} ${formatTurnClock(snapshot.seconds)}` : "";
  el.tournamentSpectatorTurn.textContent = `${selected.current_turn}の手番${clockText}`;
}

function acceptSpecialRoomState(msg) {
  if (msg.rule_details) state.roomRuleDetails[msg.room_id || currentRoomId()] = msg.rule_details;
  state.specialRoomRules = msg.available_room_rules || [];
  state.specialRuleOwner = msg.rule_owner_id || null;
  state.specialRuleChangeAllowed = !!msg.rule_change_allowed;
  if (typeof msg.allow_composite === "boolean") state.allowComposite = msg.allow_composite;
}

function renderHyakkiControls() {
  const control = document.getElementById("specialRuleControl");
  const select = document.getElementById("specialRuleSelect");
  const rule = isTournamentRoom() ? state.tournament?.rule : state.roomRuleDetails[currentRoomId()];
  const help = document.getElementById("hyakkiRuleHelp");
  if (help) {
    help.classList.toggle("hidden", !rule?.description);
    document.getElementById("hyakkiRuleDescription").textContent = rule?.description || "";
  }
  if (control && select) {
    const visible = state.roomJoined && currentRoomId() === "hyakki_archive_1";
    control.classList.toggle("hidden", !visible);
    const signature = JSON.stringify(state.specialRoomRules);
    if (select.dataset.signature !== signature) {
      select.replaceChildren(...state.specialRoomRules.map(item => {
        const option = document.createElement("option");
        option.value = item.key;
        option.textContent = item.label;
        return option;
      }));
      select.dataset.signature = signature;
    }
    select.value = rule?.key || "";
    select.disabled = !state.specialRuleChangeAllowed || state.roomState === "playing" || state.specialRuleOwner !== state.playerId;
    select.onchange = () => send({type: "set_special_room_rule", rule_key: select.value});
  }
  const toggle = document.getElementById("kjqjConvert");
  const wrapper = document.getElementById("kjqjControl");
  if (wrapper && toggle) {
    const opponents = state.handCounts.filter(p => p.id !== state.playerId);
    const eligible = rule?.kjqj_conversion && isMyTurn() && !state.compositeMode
      && state.hand.length <= 12 && opponents.length === 1 && opponents[0].count >= 13
      && state.selectedCards.length === 4;
    wrapper.classList.toggle("hidden", !eligible);
    toggle.disabled = !eligible;
    if (!eligible) toggle.checked = false;
  }
}

function renderAll() {
  renderHyakkiControls();
  document.body.dataset.mode = state.appMode;
  el.setupPanel.classList.toggle("hidden", state.appMode !== "setup");
  el.roomPanel.classList.toggle("hidden", state.appMode === "setup");
  // Reveal the board before measuring card rows when a waiting player starts a game.
  renderGameVisibility();
  el.publishNameToggle.disabled = state.roomJoined;
  updateIdentityModeUi();
  renderSoundToggle();
  renderRoomChoice();
  renderRegisteredCustomization();
  renderRecruitments();
  renderChat();
  el.playStatus.textContent = state.isWaiting
    ? state.roomState === "playing"
      ? "対戦中"
      : "対戦待ち"
    : "観戦中";
  const tournamentRoom = isTournamentRoom();
  const startRequestPending = Boolean(state.startGameRequest);
  el.readyBtn.textContent = state.isWaiting ? "待機をやめる" : "対戦に参加";
  el.readyBtn.classList.toggle("hidden", tournamentRoom);
  el.addCpuBtn.classList.toggle("hidden", tournamentRoom);
  el.startBtn.classList.toggle("hidden", tournamentRoom);
  el.readyBtn.disabled = tournamentRoom || state.roomState === "playing" || startRequestPending;
  el.addCpuBtn.textContent = state.currentRoomHasCpu ? "CPU退出" : "CPU追加";
  el.addCpuBtn.setAttribute("aria-expanded", String(state.cpuChooserOpen && !state.currentRoomHasCpu));
  el.addCpuBtn.disabled = startRequestPending || state.roomState === "playing" || (
    !state.currentRoomHasCpu
    && !(state.roomCpuProfiles[currentRoomId()] || []).length
  );
  const participants = state.players.filter(player => player.status === "waiting");
  const maxPlayers = state.roomRuleDetails[currentRoomId()]?.max_players || 2;
  el.startBtn.disabled = tournamentRoom || startRequestPending || state.roomState === "playing" || !state.isWaiting || participants.length < 1 || participants.length > maxPlayers;
  if (!state.isWaiting && participants.length >= maxPlayers && state.roomRuleDetails[currentRoomId()]?.multiplayer_enabled) el.readyBtn.disabled = true;
  if (el.reconnectPolicyNote) {
    el.reconnectPolicyNote.textContent = `通信切断時は対戦中${formatDuration(state.playingDisconnectGraceSeconds)}、待機中${formatDuration(state.waitingDisconnectGraceSeconds)}まで同じブラウザから復帰できます。猶予切れで退室となり、再入室はメニューから行います。「退室」は復帰待ちになりません。`;
  }
  renderCpuChooser();
  renderTurnOrderSettings();
  el.playBtn.disabled = !isMyTurn() || !state.selectedCards.length || (state.compositeMode && !state.compositeTokens.length);
  el.playBtn.textContent = isHnpChallengeSelection() ? "HNPチャレンジ" : "出す";
  el.compositeModeBtn.disabled = !state.allowComposite || state.roomState !== "playing" || !state.hand.length;
  el.compositeModeBtn.textContent = "合成数出し";
  el.compositeModeBtn.classList.toggle("hidden", state.compositeMode || !state.allowComposite);
  el.drawBtn.disabled = !isMyTurn();
  el.passBtn.disabled = !isMyTurn();
  const watchingTurn = state.roomState === "playing" && !state.isWaiting;
  el.turnBadge.textContent = isMyTurn()
    ? "あなたの番"
    : watchingTurn
      ? state.currentTurn
        ? `${state.currentTurn}の番`
        : "手番待ち"
      : state.roomState === "playing"
        ? "相手の番"
        : "待機中";
  el.turnBadge.classList.toggle("ready", isMyTurn());
  el.turnBadge.classList.toggle("alert", state.roomState === "playing" && state.isWaiting && !isMyTurn());
  el.turnBadge.classList.toggle("spectating", watchingTurn);
  renderTurnClock();
  renderHandMetrics();
  renderNextHint();
  renderHand();
  renderSelection();
  renderCompositeZone();
  renderAssist();
  renderTournament();
  renderTournamentWorkspace();
}

function renderGameVisibility() {
  const playing = state.roomState === "playing";
  const watching = playing && !state.isWaiting;
  el.gameColumn?.classList.toggle("hidden", !playing);
  el.playArea?.classList.toggle("hidden", !playing || watching);
  if (el.spectatorTurn) {
    el.spectatorTurn.classList.toggle("hidden", !watching);
    el.spectatorTurn.textContent = watching ? `${state.currentTurn || "プレイヤー"}の番` : "";
  }
  if (!playing || watching) setActionError("");
}

function renderRecruitments() {
  if (!CONFIG.features.recruitment || !el.recruitmentList) return;
  updateRecruitmentTimeBounds();
  const posts = state.recruitments.filter((post) => {
    const scheduledAt = new Date(post.scheduled_at);
    return !Number.isNaN(scheduledAt.getTime()) && scheduledAt > new Date();
  });
  el.recruitmentCount.textContent = `${posts.length} / ${state.recruitmentMaxCount}件`;
  el.recruitmentList.replaceChildren();

  if (!posts.length) {
    const empty = document.createElement("p");
    empty.className = "recruitment-empty";
    empty.textContent = state.connected
      ? "現在の募集はありません。最初の募集を投稿できます。"
      : "サーバーへ接続すると募集を表示します。";
    el.recruitmentList.append(empty);
  }

  posts.forEach((post) => {
    const scheduledAt = new Date(post.scheduled_at);
    const card = document.createElement("article");
    card.className = "recruitment-card";
    card.classList.toggle("mine", !!post.can_delete);

    const time = document.createElement("div");
    time.className = "recruitment-time";
    const timeLabel = document.createElement("strong");
    timeLabel.textContent = new Intl.DateTimeFormat("ja-JP", {
      hour: "2-digit",
      minute: "2-digit",
    }).format(scheduledAt);
    const dateLabel = document.createElement("small");
    dateLabel.textContent = new Intl.DateTimeFormat("ja-JP", {
      month: "numeric",
      day: "numeric",
      weekday: "short",
    }).format(scheduledAt);
    time.append(timeLabel, dateLabel);

    const person = document.createElement("div");
    person.className = "recruitment-person";
    const name = document.createElement("strong");
    name.textContent = post.name || "プレイヤー";
    const rule = document.createElement("span");
    rule.className = "recruitment-rule";
    rule.textContent = post.rule_label || "希望ルール未設定";
    person.append(name, rule);
    if (post.can_delete) {
      const ownerBadge = document.createElement("span");
      ownerBadge.className = "recruitment-owner-badge";
      ownerBadge.textContent = "あなたの募集";
      person.append(ownerBadge);
    }

    card.append(time, person);
    if (post.can_delete) {
      const deleteButton = document.createElement("button");
      deleteButton.type = "button";
      deleteButton.className = "recruitment-delete";
      deleteButton.dataset.deleteRecruitment = post.id;
      deleteButton.textContent = "削除";
      deleteButton.setAttribute("aria-label", `${post.name || "自分"}の募集を削除`);
      card.append(deleteButton);
    }
    el.recruitmentList.append(card);
  });

  const ownsPost = posts.some((post) => post.can_delete);
  const boardFull = posts.length >= state.recruitmentMaxCount;
  el.recruitmentSubmitBtn.disabled = (
    !state.publishName
    || !state.connected
    || state.recruitmentSubmitPending
    || ownsPost
    || boardFull
  );
  el.recruitmentSubmitBtn.textContent = state.recruitmentSubmitPending
    ? "投稿中…"
    : ownsPost
      ? "1件投稿済み"
      : boardFull
        ? "現在5件あります"
        : !state.publishName ? "投稿には名前の公開が必要です" : "募集を投稿";
}

function renderTournament() {
  if (!CONFIG.features.tournament || !el.tournamentPanel) return;
  const visible = state.roomJoined && isTournamentRoom();
  el.tournamentPanel.classList.toggle("hidden", !visible);
  if (!visible) return;

  const tournament = state.tournament;
  const statusLabels = {
    scheduled: "開催予定",
    registration: "参加受付中",
    running: "進行中",
    finished: "終了",
    cancelled: "中止",
    unavailable: "未開催",
  };
  el.tournamentTitle.textContent = tournament?.title || "定期大会";
  el.tournamentStatusBadge.textContent = statusLabels[tournament?.status] || "未開催";
  if (tournament?.status === "running" && tournament.cancellation_requested_at) el.tournamentStatusBadge.textContent = "中止待ち";
  el.tournamentStatusBadge.dataset.status = tournament?.status || "unavailable";
  if (el.tournamentRuleSummary) {
    el.tournamentRuleSummary.textContent = tournament?.rule?.summary || "未設定";
  }

  if (!tournament || tournament.status === "unavailable") {
    el.tournamentSchedule.textContent = "次回日程は未設定です。";
    el.tournamentMessage.textContent = "管理者が日程とルールを設定すると、ここで参加登録できます。";
  } else {
    el.tournamentSchedule.textContent = `受付 ${formatTournamentDate(tournament.registration_opens_at)} / 開始 ${formatTournamentDate(tournament.starts_at)}`
      + (tournament.pairing_mode === "flexible" ? ` / 途中参加は${formatTournamentDate(tournament.registration_closes_at)}まで` : "");
    el.tournamentMessage.textContent = tournament.status === "registration"
      ? `${tournament.participant_count}/${tournament.max_participants}人が登録済みです。`
      : tournament.status === "scheduled"
        ? "受付開始時刻になると参加登録ボタンが有効になります。"
        : tournament.status === "running"
          ? tournament.pairing_mode === "flexible" ? "空いている参加者の未対戦カードを随時呼び出します。双方の確認で開始します。受付終了後、全組み合わせの結果確定で終了します。" : "対戦はシステムが順番に割り振り、自動で開始します。"
          : tournament.status === "finished"
            ? "全試合の最終結果です。"
            : "この開催回は中止になりました。";
  }

  const registered = Boolean(state.tournamentParticipantId || tournament?.registered);
  const registrationOpen = tournament?.pairing_mode === "flexible"
    ? ["registration", "running"].includes(tournament.status) && Date.now() + state.serverOffsetMs < Date.parse(tournament.registration_closes_at)
    : tournament?.status === "registration";
  el.tournamentRegisterBtn.disabled = !state.publishName || !registrationOpen || registered;
  el.tournamentRegisterBtn.textContent = !state.publishName
    ? "参加には名前の公開が必要です"
    : registered
      ? "参加登録済み"
      : "大会に参加登録";
  el.tournamentWithdrawBtn.classList.toggle("hidden", !registered || tournament?.status !== "registration");

  const pairing = ownTournamentMatch();
  el.tournamentPairing.classList.toggle("hidden", !pairing || pairing.status !== "called");
  if (pairing) {
    const isViewerMatch = [pairing.player1_id, pairing.player2_id].includes(state.tournamentParticipantId);
    const viewerReady = (pairing.ready_player_ids || []).includes(state.tournamentParticipantId);
    const player1Ready = (pairing.ready_player_ids || []).includes(pairing.player1_id);
    const player2Ready = (pairing.ready_player_ids || []).includes(pairing.player2_id);
    el.tournamentPairing.replaceChildren();
    const label = document.createElement("strong");
    label.textContent = tournamentMatchLabel(pairing);
    const names = document.createElement("span");
    names.textContent = pairing.status === "called"
      ? `${pairing.player1_name}${player1Ready ? " ✓" : ""} vs ${pairing.player2_name}${player2Ready ? " ✓" : ""}`
      : `${pairing.player1_name} vs ${pairing.player2_name}`;
    const note = document.createElement("small");
    note.dataset.tournamentCountdown = "true";
    note.textContent = tournamentPairingNote(pairing, isViewerMatch, viewerReady);
    el.tournamentPairing.append(label, names, note);
    if (pairing.status === "called" && isViewerMatch && !viewerReady) {
      const readyButton = document.createElement("button");
      readyButton.type = "button";
      readyButton.className = "primary-button tournament-match-ready-button";
      readyButton.textContent = "この対戦に参加";
      readyButton.addEventListener("click", () => readyForTournamentMatch(pairing.match_id));
      el.tournamentPairing.appendChild(readyButton);
    }
  }

  renderTournamentLeagueTable(tournament?.league_table);
  el.tournamentStandings.replaceChildren();
  (tournament?.standings || []).forEach((row) => {
    const item = document.createElement("li");
    const retired = tournament?.participants?.find(p => p.participant_id === row.participant_id)?.retired_at;
    item.textContent = `${row.rank}位 ${row.display_name}${retired ? "（棄権）" : ""} — ${row.wins}勝${row.losses}敗`;
    if (tournament?.wins_required > 1) item.textContent += ` / ${row.games_won}–${row.games_lost}本（差${row.game_difference > 0 ? "+" : ""}${row.game_difference}）`;
    if (row.participant_id === state.tournamentParticipantId) item.classList.add("self");
    el.tournamentStandings.appendChild(item);
  });
  if (!el.tournamentStandings.children.length) {
    const item = document.createElement("li");
    item.textContent = "結果はまだありません";
    item.classList.add("empty");
    el.tournamentStandings.appendChild(item);
  }
  if (el.tournamentTimingNote) {
    const readySeconds = tournament?.match_ready_seconds ?? 60;
    const turnSeconds = tournament?.turn_time_limit_seconds ?? 60;
    const playingSeconds = tournament?.playing_disconnect_grace_seconds ?? 60;
    const waitingSeconds = tournament?.waiting_disconnect_grace_seconds ?? 60;
    const callPolicy = tournament?.pairing_mode === "flexible"
      ? `参加確認は${readySeconds}秒以内です。未確認なら呼び出しを解除し、受付を停止します。不在または無反応による受付停止から5分で棄権が確定します。通信切断は5分以内に復帰すると自動で受付を再開します。未確認・退出による停止は「対戦受付を再開」を押してください。棄権後は観戦のみです。再戦はありません。`
      : `対戦呼び出しは両者確認で即開始、未確認でも両者接続中なら${readySeconds}秒後に自動開始します。`;
    el.tournamentTimingNote.textContent = `${tournament?.wins_required || 1}本先取。${tournament?.wins_required > 1 ? "初戦の先後はランダム、以降は勝敗に関係なく交代します。" : ""}対局は1手${turnSeconds}秒で、時間切れは自動パスです。${callPolicy} 切断した席の保持は対戦中${formatDuration(playingSeconds)}、ロビー待機中${formatDuration(waitingSeconds)}です。順位は試合勝利数→本数差→直接対決（同順位者間の試合勝利数→本数差）で決定。同順位者が残ればその人たちだけで再比較し、差がつかなければ同順位です。`;
  }
  renderTournamentAvailability();
  if (tournament?.status === "running" && tournament.cancellation_requested_at && el.tournamentTimingNote) {
    el.tournamentTimingNote.textContent = "大会中止を受け付けました。進行中の対局は終了まで続け、新しい対局は開始しません。";
  }
}

function tournamentMatchLabel(match) {
  return state.tournament?.pairing_mode === "flexible" || match?.round_no === 0
    ? `対戦 #${match?.sequence_no || "-"}` : `第${match?.round_no || "-"}ラウンド`;
}

function renderTournamentAvailability() {
  if (!el.tournamentAvailability) return;
  const participant = state.tournament?.participants?.find(p => p.participant_id === state.tournamentParticipantId);
  const visible = state.roomJoined && isTournamentRoom() && state.tournament?.pairing_mode === "flexible" && !!participant;
  el.tournamentAvailability.classList.toggle("hidden", !visible);
  if (!visible) return;
  const running = state.tournament.status === "running";
  const paused = !!participant.unavailable_since && !participant.retired_at && running;
  const seconds = Math.max(0, Math.ceil((Date.parse(participant.retirement_deadline_at) - Date.now() - state.serverOffsetMs) / 1000));
  el.tournamentAvailabilityText.textContent = participant.retired_at ? "棄権確定。この開催回は観戦のみ可能です。"
    : paused ? `対戦受付を停止しています。棄権まで残り${seconds}秒（猶予5分）。${participant.unavailable_reason === "disconnected" ? "通信復帰すると自動で受付を再開します。" : "「対戦受付を再開」を押してください。"}`
    : running ? "対戦受付中。未対戦の相手が空くと呼び出します。退出・切断による不在が5分続くと棄権になります。"
    : state.tournament.status === "finished" ? "大会終了。最終順位を大会情報から確認できます。" : "参加登録済みです。";
  el.tournamentResumeBtn.classList.toggle("hidden", !paused);
  el.tournamentResumeBtn.disabled = !state.connected || seconds <= 0;
  el.tournamentRetireBtn.classList.toggle("hidden", !running || !!participant.retired_at);
}

function renderTournamentWorkspace() {
  if (!el.tournamentDetails) return;
  const visible = state.roomJoined && isTournamentRoom();
  el.roomPanel.classList.toggle("tournament-unified", visible);
  el.sideColumn?.classList.remove("hidden");
  el.logColumn?.classList.remove("hidden");
  el.tournamentDetails.classList.toggle("hidden", !visible);
  if (!visible) {
    el.tournamentAvailability?.classList.add("hidden");
    el.gameColumn?.classList.toggle("hidden", state.roomState !== "playing");
    el.tournamentSpectatorPanel?.classList.add("hidden");
    el.tournamentFinishedPanel?.classList.add("hidden");
    el.tournamentStageControls?.classList.add("hidden");
    el.tournamentPairing?.classList.add("hidden");
    return;
  }
  const ownVisible = state.roomState === "playing";
  const finishedVisible = !ownVisible && state.tournamentView === "finished" && !!state.tournamentFinishedMatch;
  const watching = !ownVisible && state.tournamentView === "watch" && !!state.tournamentObservedMatch;
  const activeMatches = (state.tournament?.active_matches || []).filter(match => ["called", "playing"].includes(match.status));
  el.gameColumn.classList.toggle("hidden", !ownVisible);
  el.tournamentFinishedPanel.classList.toggle("hidden", !finishedVisible);
  el.tournamentSpectatorPanel.classList.toggle("hidden", ownVisible || finishedVisible);
  el.tournamentStageControls.classList.toggle("hidden", ownVisible || (!finishedVisible && !watching && !state.tournamentFinishedMatch));
  el.tournamentShowMatchesBtn.classList.toggle("hidden", (!finishedVisible && !watching) || (finishedVisible && !activeMatches.length));
  el.tournamentShowFinishedBtn.classList.toggle("hidden", finishedVisible || !state.tournamentFinishedMatch);
  el.tournamentFinishedResult.textContent = state.tournamentFinishedMatch?.winner_name
    ? `対戦終了 · ${state.tournamentFinishedMatch.winner_name}の勝利`
    : "対戦終了";
  renderTournamentSpectator(activeMatches);
  const shownMatch = ownVisible ? state.tournamentOwnMatch
    : finishedVisible ? state.tournamentFinishedMatch : watching ? state.tournamentObservedMatch : null;
  const place = shownMatch ? tournamentMatchLabel(shownMatch) + (state.tournament?.pairing_mode !== "flexible" && shownMatch.table_no ? `・第${shownMatch.table_no}卓` : "") : "";
  el.roomHeading.textContent = ownVisible ? `大会 対戦場所 · ${place}`
    : finishedVisible ? `大会 対戦終了 · ${place}`
    : watching ? `大会 観戦場所 · ${place}` : "大会ロビー";
  el.roomBadge.textContent = [state.tournament?.title, state.tournament?.rule?.summary].filter(Boolean).join(" / ");
  el.playStatus.textContent = ownVisible ? "対戦中" : finishedVisible ? "対戦終了"
    : watching ? (["completed", "skipped"].includes(shownMatch.status) ? "観戦終了" : "観戦中")
    : ownTournamentMatch()?.status === "called" ? "呼び出し中" : "大会待機中";
  if (!shownMatch && state.tournament?.pairing_mode === "flexible") {
    const participant = state.tournament.participants?.find(p => p.participant_id === state.tournamentParticipantId);
    if (participant?.retired_at) el.playStatus.textContent = "棄権";
    else if (participant?.unavailable_since) el.playStatus.textContent = "受付停止";
  }
  if (shownMatch) {
    el.playerList.textContent = [shownMatch.player1_name, shownMatch.player2_name].filter(Boolean).join("、") || el.playerList.textContent;
    el.watcherList.textContent = `${shownMatch.viewer_count || 0}人`;
  } else {
    el.playerList.textContent = (state.tournament?.participants || []).map(p => p.display_name).join("、") || "なし";
    el.watcherList.textContent = state.players.filter(p => p.status !== "waiting").map(playerLabel).join("、") || "なし";
  }
  el.playerList.title = el.playerList.textContent;
  el.watcherList.title = el.watcherList.textContent;
  if (ownVisible) renderFieldCards();
  renderChat();
}

function renderTournamentSpectator(activeMatches) {
  if (!el.tournamentMatchCards) return;
  el.tournamentMatchCards.replaceChildren();
  activeMatches.forEach((match) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "tournament-match-card";
    button.dataset.tournamentMatchId = match.match_id;
    button.classList.toggle("active", state.tournamentObservedMatchId === match.match_id);

    const round = document.createElement("small");
    round.textContent = tournamentMatchLabel(match) + (state.tournament?.pairing_mode !== "flexible" && match.table_no ? `・第${match.table_no}卓` : "");
    const names = document.createElement("strong");
    names.textContent = `${match.player1_name} vs ${match.player2_name}`;
    const status = document.createElement("span");
    status.className = "tournament-match-card-status";
    const handText = (match.hand_counts || []).length
      ? (match.hand_counts || []).map((item) => `${item.display_name} ${item.count}枚`).join(" / ")
      : "参加確認を待っています";
    status.textContent = match.status === "playing"
      ? `${match.current_turn ? `${match.current_turn}の手番` : "対戦中"} · ${handText}`
      : handText;
    button.append(round, names, status);
    el.tournamentMatchCards.appendChild(button);
  });

  const selected = state.tournamentView === "watch" ? state.tournamentObservedMatch : null;
  if (el.tournamentSpectatorHeading) el.tournamentSpectatorHeading.textContent = !selected ? "進行中の対戦"
    : ["completed", "skipped"].includes(selected.status) ? "観戦した対戦" : "観戦中の対戦";
  el.tournamentSpectatorList.classList.toggle("hidden", !!selected);
  el.tournamentSpectatorEmpty.classList.toggle("hidden", Boolean(selected));
  el.tournamentSpectatorEmpty.textContent = activeMatches.length
    ? "観戦する対戦を選んでください。"
    : "現在進行中の対戦はありません。";
  el.tournamentSpectatorBoard.classList.toggle("hidden", !selected);
  if (!selected) {
    el.tournamentSpectatorStatus.textContent = activeMatches.length ? "選択待ち" : "待機中";
    el.tournamentSpectatorStatus.dataset.status = "unavailable";
    return;
  }

  const statusLabels = {
    pending: "呼び出し解除",
    called: "呼び出し中",
    playing: "対戦中",
    completed: "終了",
    skipped: "スキップ",
  };
  el.tournamentSpectatorStatus.textContent = statusLabels[selected.status] || selected.status || "待機中";
  el.tournamentSpectatorStatus.dataset.status = selected.status || "unavailable";
  el.tournamentSpectatorTitle.textContent = `${tournamentMatchLabel(selected)} ${selected.player1_name} vs ${selected.player2_name}`;
  el.tournamentSpectatorTurn.textContent = selected.winner_name
    ? `勝者 ${selected.winner_name}`
    : selected.current_turn
      ? `${selected.current_turn}の手番`
      : "開始待ち";
  el.tournamentSpectatorDeck.textContent = selected.deck_count ?? "-";
  el.tournamentSpectatorFieldNumber.textContent = displayFieldNumber(selected.field_number);
  el.tournamentSpectatorViewerCount.textContent = `${selected.viewer_count || 0}人`;

  const fieldCards = selected.field || [];
  el.tournamentSpectatorFieldCards.replaceChildren();
  if (!fieldCards.length) {
    el.tournamentSpectatorFieldCards.textContent = "まだ何も出ていません";
    el.tournamentSpectatorFieldCards.classList.add("empty");
  } else {
    el.tournamentSpectatorFieldCards.classList.remove("empty");
    setCardRowColumns(el.tournamentSpectatorFieldCards, fieldCards.length);
    fieldCards.forEach((card, index) => {
      el.tournamentSpectatorFieldCards.appendChild(cardButton(
        { ...card, card_id: `spectator-${selected.match_id}-${index}` },
        { staticOnly: true, field: true },
      ));
    });
  }

  const counts = new Map((selected.hand_counts || []).map((item) => [item.participant_id, item.count]));
  const connected = new Set(selected.connected_player_ids || []);
  el.tournamentSpectatorPlayers.replaceChildren();
  [
    [selected.player1_id, selected.player1_name],
    [selected.player2_id, selected.player2_name],
  ].forEach(([participantId, name]) => {
    const player = document.createElement("div");
    player.className = "tournament-spectator-player";
    player.classList.toggle("current", selected.status === "playing" && selected.current_turn_participant_id === participantId);
    const playerName = document.createElement("strong");
    playerName.textContent = name || "プレイヤー";
    const detail = document.createElement("small");
    detail.textContent = counts.has(participantId) ? `残り ${counts.get(participantId)}枚` : "開始待ち";
    const connection = document.createElement("small");
    connection.textContent = connected.has(participantId) ? "接続中" : "切断中・復帰待ち";
    connection.classList.toggle("disconnected", !connected.has(participantId));
    player.append(playerName, detail, connection);
    el.tournamentSpectatorPlayers.appendChild(player);
  });

  const scoreLines = selected.score_lines || [];
  el.tournamentSpectatorScore.classList.toggle("hidden", !scoreLines.length);
  const scorePre = el.tournamentSpectatorScore.querySelector("pre");
  if (scorePre) scorePre.textContent = scoreLines.join("\n");
  el.tournamentSpectatorScore.querySelector(".conversion-notes")?.remove();
  appendConversionNotes(el.tournamentSpectatorScore, selected.conversion_notes);
  renderTournamentSpectatorTurnClock();
}

function tournamentPairingNote(pairing, isViewerMatch, viewerReady) {
  if (pairing.status === "playing") return isViewerMatch ? "対戦中です" : "現在の対戦";
  if (pairing.status !== "called") return isViewerMatch ? "あなたの対戦です" : "現在の対戦";
  const remaining = tournamentReadySecondsRemaining(pairing);
  if (state.tournament?.pairing_mode === "flexible") return viewerReady
    ? `参加確認済み・相手を待っています（確認期限まで${remaining}秒）`
    : `参加確認を押してください（確認期限まで${remaining}秒・未確認なら呼び出し解除）`;
  if (isViewerMatch && viewerReady) return `参加確認済み・相手を待っています（自動開始まで${remaining}秒）`;
  if (isViewerMatch) return `あなたの対戦です（自動開始まで${remaining}秒）`;
  return `対戦者を呼び出し中（自動開始まで${remaining}秒）`;
}

function tournamentReadySecondsRemaining(pairing) {
  if (!pairing?.ready_deadline_at) return state.tournament?.match_ready_seconds ?? 60;
  return Math.max(0, Math.ceil((Date.parse(pairing.ready_deadline_at) - Date.now()) / 1000));
}

function renderTournamentCallCountdown() {
  if (!state.roomJoined || !isTournamentRoom()) return;
  renderTournamentAvailability();
  if (state.tournament?.pairing_mode === "flexible" && el.tournamentRegisterBtn && Date.now() + state.serverOffsetMs >= Date.parse(state.tournament.registration_closes_at)) el.tournamentRegisterBtn.disabled = true;
  const pairing = ownTournamentMatch();
  const note = el.tournamentPairing?.querySelector("[data-tournament-countdown]");
  if (!pairing || !note) return;
  const isViewerMatch = [pairing.player1_id, pairing.player2_id].includes(state.tournamentParticipantId);
  const viewerReady = (pairing.ready_player_ids || []).includes(state.tournamentParticipantId);
  note.textContent = tournamentPairingNote(pairing, isViewerMatch, viewerReady);
}

function renderTournamentLeagueTable(leagueTable) {
  if (!el.tournamentLeagueTable) return;
  el.tournamentLeagueTable.replaceChildren();
  const players = leagueTable?.players || [];
  if (!players.length) {
    el.tournamentLeagueTable.textContent = "組合せ確定後に表示します。";
    el.tournamentLeagueTable.classList.add("empty");
    return;
  }
  el.tournamentLeagueTable.classList.remove("empty");
  const table = document.createElement("table");
  const head = document.createElement("thead");
  const headRow = document.createElement("tr");
  const corner = document.createElement("th");
  corner.textContent = "選手";
  headRow.appendChild(corner);
  players.forEach((player) => {
    const cell = document.createElement("th");
    cell.textContent = player.display_name;
    cell.title = player.display_name;
    headRow.appendChild(cell);
  });
  head.appendChild(headRow);
  table.appendChild(head);
  const body = document.createElement("tbody");
  (leagueTable.rows || []).forEach((row) => {
    const tr = document.createElement("tr");
    const name = document.createElement("th");
    name.textContent = row.display_name;
    tr.appendChild(name);
    players.forEach((opponent) => {
      const result = row.cells?.[opponent.participant_id] || { result: "pending", label: "・" };
      const cell = document.createElement("td");
      cell.textContent = result.label;
      cell.className = `league-result league-result-${result.result}`;
      cell.title = `${row.display_name} vs ${opponent.display_name}: ${result.label}`;
      tr.appendChild(cell);
    });
    body.appendChild(tr);
  });
  table.appendChild(body);
  el.tournamentLeagueTable.appendChild(table);
}

function formatDuration(seconds) {
  const total = Number(seconds) || 0;
  if (total % 60 === 0) return `${total / 60}分`;
  return `${total}秒`;
}

function formatTournamentDate(value) {
  if (!value) return "未設定";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("ja-JP", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function readSoundPreference() {
  try {
    return localStorage.getItem(SOUND_SETTING_KEY) === "true";
  } catch {
    return false;
  }
}

function saveSoundPreference() {
  try {
    localStorage.setItem(SOUND_SETTING_KEY, String(state.soundEnabled));
  } catch {
    // 保存できない環境でも、このページを開いている間は切り替えを有効にする。
  }
}

function getPlayerJoinedAudio() {
  if (!playerJoinedAudio) {
    playerJoinedAudio = new Audio(PLAYER_JOINED_SOUND_URL);
    playerJoinedAudio.preload = "auto";
  }
  return playerJoinedAudio;
}

function getTurnEffectAudio(name) {
  if (!turnEffectAudios.has(name)) {
    const audio = new Audio(`${CONFIG.soundAssetsBaseUrl || "./assets/sounds"}/${name}.mp3`);
    audio.preload = "auto";
    turnEffectAudios.set(name, audio);
  }
  return turnEffectAudios.get(name);
}

function toggleSound() {
  state.soundEnabled = !state.soundEnabled;
  saveSoundPreference();
  renderSoundToggle();
  if (state.soundEnabled) unlockSoundPlayback();
  else {
    [playerJoinedAudio, ...turnEffectAudios.values()].forEach((audio) => audio?.pause());
  }
}

function renderSoundToggle() {
  el.soundToggleBtn.classList.toggle("is-on", state.soundEnabled);
  el.soundToggleBtn.setAttribute("aria-pressed", String(state.soundEnabled));
  el.soundToggleBtn.setAttribute(
    "aria-label",
    state.soundEnabled ? "効果音をオフにする" : "効果音をオンにする",
  );
  el.soundToggleBtn.title = `効果音：${state.soundEnabled ? "オン" : "オフ"}`;
}

function unlockSoundPlayback() {
  if (!state.soundEnabled || soundUnlockPromise) return soundUnlockPromise;
  const audios = [getPlayerJoinedAudio(), getTurnEffectAudio("turn-warning"), getTurnEffectAudio("turn-timeout")];
  soundUnlockPromise = Promise.all(audios.map((audio) => {
    const previousVolume = audio.volume;
    audio.muted = true;
    audio.volume = 0;
    return audio.play()
    .then(() => {
      audio.pause();
      audio.currentTime = 0;
    })
    .catch(() => {})
    .finally(() => {
      audio.pause();
      audio.currentTime = 0;
      audio.volume = previousVolume;
      audio.muted = false;
    });
  })).finally(() => { soundUnlockPromise = null; });
  return soundUnlockPromise;
}

function playPlayerJoinedSound() {
  playEffectSound(getPlayerJoinedAudio());
}

function playEffectSound(audio, stillRelevant = () => true) {
  if (!state.soundEnabled) return;
  if (soundUnlockPromise) {
    soundUnlockPromise.then(() => playEffectSound(audio, stillRelevant));
    return;
  }
  if (!stillRelevant()) return;
  audio.pause();
  audio.currentTime = 0;
  audio.muted = false;
  audio.play().catch(() => {});
}

function renderCpuChooser() {
  const profiles = state.roomCpuProfiles[currentRoomId()] || [];
  const shouldShow = state.cpuChooserOpen
    && !state.currentRoomHasCpu
    && state.roomState !== "playing"
    && profiles.length > 0;
  el.addCpuBtn.setAttribute("aria-expanded", String(shouldShow));
  el.cpuChooser.classList.toggle("hidden", !shouldShow);
  if (!shouldShow) return;

  const selectedExists = profiles.some((profile) => profile.key === state.selectedCpuKey);
  if (!selectedExists) {
    const defaultCpuKey = currentRoomOption().defaultCpuKey;
    state.selectedCpuKey = profiles.some((profile) => profile.key === defaultCpuKey)
      ? defaultCpuKey
      : profiles[0].key;
  }

  el.cpuProfileSelect.replaceChildren(...profiles.map((profile) => {
    const option = document.createElement("option");
    option.value = profile.key;
    option.textContent = profile.label;
    return option;
  }));
  el.cpuProfileSelect.value = state.selectedCpuKey;

  const selected = profiles.find((profile) => profile.key === state.selectedCpuKey);
  const description = selected?.description || "このCPUの説明はありません。";
  const campaignPrefix = CONFIG.features.campaign
    && state.selectedRoomGroupKey === CONFIG.roomGroupOrder[0]
    && selected?.key === "gold_planner"
    ? "【週次チャレンジ対象】 "
    : "";
  el.cpuProfileDescription.textContent = `${campaignPrefix}${description}`;
  el.confirmCpuBtn.textContent = `${selected?.label || "CPU"}を追加`;
}

function renderRoomChoice() {
  const room = currentRoomOption();
  const roomId = currentRoomId();
  const groupButtons = [
    el.roomGroupPrimaryBtn,
    el.roomGroupSecondaryBtn,
    el.roomGroupTertiaryBtn,
  ];

  el.roomGroupPrimaryBtn.parentElement.classList.toggle("hidden", CONFIG.roomGroupOrder.length < 2);
  groupButtons.forEach((button, index) => {
    if (!button) return;
    const groupKey = CONFIG.roomGroupOrder[index];
    button.classList.toggle("hidden", !groupKey);
    button.classList.toggle("active", !!groupKey && state.selectedRoomGroupKey === groupKey);
    button.disabled = state.roomJoined || !groupKey;
    button.setAttribute("aria-pressed", String(!!groupKey && state.selectedRoomGroupKey === groupKey));
  });
  renderTournamentTabNotice();
  renderRoomList();

  el.practiceBtn.textContent = room.tournament
    ? "大会ロビーに入室する"
    : `${room.label} ルーム${room.roomNumber}に入室する`;
  el.practiceBtn.disabled = !state.connected || !isRoomSelectable(state.selectedRoomKey);
  const turnTimeLimit = state.roomTurnTimeLimits[roomId];
  const turnClockBadge = Number.isFinite(turnTimeLimit)
    ? room.tournament ? `${turnTimeLimit}秒` : `対人${turnTimeLimit}秒`
    : "";
  el.roomBadge.textContent = [state.roomRuleDetails[roomId]?.summary || room.badge, turnClockBadge].filter(Boolean).join(" / ");
  el.roomHeading.textContent = room.tournament
    ? "大会ロビー"
    : `${room.label}ルーム ${room.roomNumber}`;
  const registeredNumberLimit = state.roomRegisteredNumberLimits[roomId];
  el.registerLimitNote.classList.toggle("hidden", !Number.isFinite(registeredNumberLimit));
  if (Number.isFinite(registeredNumberLimit)) {
    el.registerLimitNote.textContent = `${room.label}は素数・合成数あわせて${registeredNumberLimit}件まで登録できます。`;
  }
  if (state.connected && state.appMode === "setup") {
    renderServerLobbyStatus();
  }
}

function renderTournamentTabNotice() {
  if (!el.tournamentTabNotice) return;
  const tournaments = Object.values(state.tournaments || {})
    .filter((tournament) => tournament && ["scheduled", "registration", "running"].includes(tournament.status))
    .sort((left, right) => {
      if (left.status === "running" && right.status !== "running") return -1;
      if (right.status === "running" && left.status !== "running") return 1;
      return (Date.parse(left.starts_at) || Infinity) - (Date.parse(right.starts_at) || Infinity);
    });
  const tournament = tournaments[0];
  el.tournamentTabNotice.classList.toggle("hidden", !tournament);
  if (!tournament) {
    el.tournamentTabNotice.textContent = "";
    return;
  }

  const statusLabel = tournament.status === "running"
    ? "大会進行中"
    : tournament.status === "registration"
      ? "参加受付中"
      : "開催予定";
  const schedule = tournament.status === "running"
    ? ""
    : ` · ${formatTournamentDate(tournament.starts_at)}開始`;
  const title = tournament.title ? `「${tournament.title}」` : "";
  const additionalCount = tournaments.length > 1 ? ` ほか${tournaments.length - 1}件` : "";
  el.tournamentTabNotice.textContent = `${statusLabel}${schedule} ${title}${additionalCount}`.trim();
}

function renderRoomList() {
  const roomGroup = currentRoomGroupOption();
  el.roomPickerHint.textContent = `${roomGroup.label}の入室人数`;
  el.roomList.setAttribute("aria-label", `${roomGroup.label}の部屋選択`);
  el.roomList.replaceChildren();

  roomGroup.roomKeys.forEach((roomKey) => {
    const room = CONFIG.rooms[roomKey];
    const available = isRoomAvailable(roomKey);
    const count = available ? state.roomCounts[room.roomId] ?? 0 : null;
    const full = available && count >= CONFIG.maxRoomPlayers;
    const active = state.selectedRoomKey === roomKey;
    const tournament = room.tournament ? state.tournaments[room.roomId] : null;
    const status = !available
      ? "準備中"
      : full
        ? "満員"
        : tournament?.status === "registration"
          ? `参加受付中 ${tournament.participant_count}/${tournament.max_participants}人`
          : tournament?.status === "running"
            ? "大会進行中"
            : tournament?.status === "scheduled"
              ? "開催予定"
              : count > 0 ? "参加者あり" : "空いています";

    const button = document.createElement("button");
    button.type = "button";
    button.className = "room-slot-card";
    button.classList.toggle("compact", !!roomGroup.compactRooms);
    button.dataset.roomKey = roomKey;
    button.disabled = state.roomJoined || !available || full;
    button.classList.toggle("active", active);
    button.classList.toggle("unavailable", !available);
    button.classList.toggle("full", full);
    button.classList.toggle("has-players", available && count > 0 && !full);
    button.setAttribute("role", "radio");
    button.setAttribute("aria-checked", String(active));
    button.setAttribute(
      "aria-label",
      `${room.tournament ? "大会ロビー" : `ルーム${room.roomNumber}`}、${available ? `${count}人入室中` : "準備中"}、${status}`,
    );

    const heading = document.createElement("span");
    heading.className = "room-slot-heading";
    const dot = document.createElement("i");
    dot.className = "room-status-dot";
    dot.setAttribute("aria-hidden", "true");
    const name = document.createElement("strong");
    name.textContent = room.tournament ? "大会ロビー" : `ルーム ${room.roomNumber}`;
    heading.append(dot, name);

    const ruleTitle = document.createElement("span");
    ruleTitle.className = "room-slot-rule";
    ruleTitle.textContent = room.title || room.badge || "";

    const ruleSummary = document.createElement("small");
    ruleSummary.className = "room-slot-summary";
    const turnTimeLimit = state.roomTurnTimeLimits[room.roomId];
    const turnClockSummary = Number.isFinite(turnTimeLimit)
      ? room.tournament ? `${turnTimeLimit}秒・時間切れはパス` : `対人${turnTimeLimit}秒`
      : "";
    ruleSummary.textContent = [roomGroup.compactRooms ? "" : (state.roomRuleDetails[room.roomId]?.summary || room.summary), turnClockSummary].filter(Boolean).join(" / ");

    const population = document.createElement("span");
    population.className = "room-slot-population";
    const populationValue = document.createElement("b");
    populationValue.textContent = available ? String(count) : "−";
    const populationUnit = document.createElement("small");
    populationUnit.textContent = available ? ` / ${CONFIG.maxRoomPlayers}人` : " 人";
    population.append(populationValue, populationUnit);

    const statusLabel = document.createElement("small");
    statusLabel.className = "room-slot-status";
    statusLabel.textContent = status;
    button.append(heading);
    if (!roomGroup.compactRooms) button.append(ruleTitle);
    if (ruleSummary.textContent) button.append(ruleSummary);
    button.append(population, statusLabel);
    el.roomList.append(button);
  });
}

function renderServerLobbyStatus() {
  const roomGroup = currentRoomGroupOption();
  el.serverLabel.textContent = `${CONFIG.lobbyName} / ${roomGroup.label}の${roomGroup.roomKeys.length}部屋を表示中`;
}

function renderNextHint() {
  // Tournament play keeps this region visible; do not show assist advice in products without it.
  const hidePlayingHint = state.roomState === "playing" && !state.assistEnabled;
  el.nextHint.classList.toggle("hidden", hidePlayingHint);
  if (hidePlayingHint) {
    el.nextHint.textContent = "";
    return;
  }
  if (!state.roomJoined) {
    el.nextHint.textContent = "まず入室します。入室後に対戦参加、CPU追加、開始を選べます。";
    return;
  }
  if (state.roomState !== "playing") {
    if (isTournamentRoom()) {
      el.nextHint.textContent = state.tournament?.status === "registration"
        ? state.tournamentParticipantId
          ? "参加登録済みです。開始時刻になるとシステムが組合せと対戦を進行します。"
          : "「大会情報・参加・順位」を開き、「大会に参加登録」を押してください。"
        : state.tournament?.status === "running"
          ? state.tournament?.pairing_mode === "flexible" ? "大会進行中です。呼び出されたら参加確認を押してください。大会情報から途中参加の受付期限と順位を確認できます。" : "大会進行中です。対戦者に選ばれると自動でゲームが始まります。"
          : state.tournament?.status === "finished"
            ? "大会が終了しました。「大会情報・参加・順位」から最終結果を確認できます。"
            : "次回大会の日程と受付開始をお待ちください。";
      return;
    }
    if (!state.isWaiting) {
      el.nextHint.textContent = "観戦中です。遊ぶ場合は「対戦に参加」を押してください。";
    } else if (!state.currentRoomHasCpu) {
      el.nextHint.textContent = "「開始」で一人プレイ、CPUを追加して「開始」でCPU対戦ができます。友だちを待つ場合はこのまま待てます。";
    } else {
      el.nextHint.textContent = "準備OKです。「開始」を押すと練習対戦が始まります。";
    }
    return;
  }
  if (isMyTurn()) {
    el.nextHint.textContent = state.lastAssistCandidates.length
      ? "おすすめ候補を押すと、出すカードが自動で選ばれます。"
      : "候補がない場合はドローかパスを試してください。";
  } else {
    el.nextHint.textContent = state.isWaiting
      ? "相手の番です。場と手札を見ながら次の候補を待ちましょう。"
      : `${state.currentTurn || "プレイヤー"}の番です。`;
  }
}

function renderHand() {
  el.remainingFinishNotice.classList.toggle(
    "hidden",
    !state.selectedCards.length || !state.remainingFinishExists,
  );
  el.handCards.innerHTML = "";
  if (!state.hand.length) {
    setCardRowColumns(el.handCards, 1);
    el.handCards.textContent = state.roomState === "playing" ? "手札を待っています" : "ゲーム開始後に表示されます";
    el.handCards.classList.add("empty-row");
    return;
  }
  const selectedIds = new Set(state.selectedCards.map((card) => card.card_id));
  const compositeIds = new Set(state.compositeTokens.filter((token) => token.kind === "card").map((token) => token.card_id));
  const visibleHand = state.hand.filter((card) => !selectedIds.has(card.card_id) && !compositeIds.has(card.card_id));
  if (!visibleHand.length) {
    setCardRowColumns(el.handCards, 1);
    el.handCards.textContent = "すべて選択中または材料中";
    el.handCards.classList.add("empty-row");
    return;
  }
  setCardRowColumns(el.handCards, visibleHand.length);
  el.handCards.classList.remove("empty-row");
  visibleHand.forEach((card) => {
    const btn = cardButton(card);
    btn.addEventListener("click", () => toggleCard(card, "hand"));
    el.handCards.appendChild(btn);
  });
}

function renderSelection() {
  el.selectedCards.innerHTML = "";
  if (!state.selectedCards.length) {
    if (state.assistFilters.target_scope === "unselected") state.assistFilters.target_scope = "all";
    setCardRowColumns(el.selectedCards, 1);
    el.selectedCards.textContent = "未選択";
    el.selectedCards.classList.add("empty-row");
    el.selectedTitle.textContent = "選択中: なし";
  } else {
    setCardRowColumns(el.selectedCards, state.selectedCards.length);
    el.selectedCards.classList.remove("empty-row");
    state.selectedCards.forEach((card) => {
      const btn = cardButton(card);
      btn.classList.add("selected");
      btn.addEventListener("click", () => toggleCard(card, "selected"));
      el.selectedCards.appendChild(btn);
    });
    const number = selectedNumberText();
    el.selectedTitle.textContent = number
      ? `選択中: ${number}${selectedNumberRegistrationLabel()}${isHnpChallengeSelection() ? " (HNP)" : ""}`
      : "選択中: X=?";
  }
  renderJokerControls();
}

function setCardRowColumns(container, count) {
  const cardCount = Math.max(1, count || 1);
  const columns = Math.min(18, cardCount);
  const styles = getComputedStyle(container);
  const cardWidth = parseFloat(styles.getPropertyValue("--card-width")) || 52;
  const configuredGap = parseFloat(styles.getPropertyValue("--card-gap")) || 0;
  const availableWidth = container.clientWidth || 0;
  const fullWidth = cardCount * cardWidth + Math.max(0, cardCount - 1) * configuredGap;

  if (availableWidth > 0 && fullWidth <= availableWidth) {
    container.style.gridTemplateColumns = `repeat(${cardCount}, var(--card-width))`;
    container.style.columnGap = "var(--card-gap)";
    return;
  }

  const overlapStep = columns > 1
    ? Math.max(1, (availableWidth - cardWidth) / (columns - 1))
    : cardWidth;
  container.style.gridTemplateColumns = `repeat(${columns}, ${overlapStep}px)`;
  container.style.columnGap = "0px";
}

function renderJokerControls() {
  el.jokerControls.innerHTML = "";
  const jokers = state.selectedCards.filter(isJoker);
  jokers.forEach((_, index) => {
    const label = document.createElement("label");
    label.textContent = `ジョーカー${index + 1}`;
    const select = document.createElement("select");
    ["inf", ...Array.from({ length: 14 }, (_, i) => String(i))].forEach((value) => {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = value === "inf" ? "∞" : value;
      select.appendChild(option);
    });
    select.value = state.jokerAssignedRanks[index] ?? "inf";
    select.addEventListener("change", () => {
      setActionError("");
      state.jokerAssignedRanks[index] = select.value;
      renderSelection();
      scheduleAssist();
    });
    label.appendChild(select);
    el.jokerControls.appendChild(label);
  });
}

function renderCompositeZone() {
  el.compositePanel.classList.toggle("hidden", !state.compositeMode);
  el.compositeCards.innerHTML = "";
  el.compositeJokerControls.innerHTML = "";
  if (!state.compositeMode) return;

  normalizeCompositeJokerRanks();
  const expression = tokensToText(state.compositeTokens, state.compositeJokerAssign);
  el.compositeTitle.textContent = `${selectedNumberText() || "?"} = ${expression || "材料未選択"}`;
  if (!state.compositeTokens.length) {
    setCardRowColumns(el.compositeCards, 1);
    el.compositeCards.textContent = "手札から材料札を選んでください";
    el.compositeCards.classList.add("empty-row");
  } else {
    setCardRowColumns(el.compositeCards, state.compositeTokens.length);
    el.compositeCards.classList.remove("empty-row");
    state.compositeTokens.forEach((token, index) => {
      if (token.kind === "op") {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "operator-token";
        btn.textContent = token.op;
        btn.title = "クリックで削除";
        btn.addEventListener("click", () => removeCompositeToken(index));
        el.compositeCards.appendChild(btn);
        return;
      }

      const card = cardForToken(token);
      const btn = cardButton(card);
      btn.classList.add("selected");
      btn.title = "クリックで材料から外す";
      btn.addEventListener("click", () => removeCompositeToken(index));
      el.compositeCards.appendChild(btn);
    });
  }

  renderCompositeJokerControls();
}

function renderCompositeJokerControls() {
  const jokers = state.compositeTokens
    .filter((token) => token.kind === "card")
    .map(cardForToken)
    .filter(isJoker);
  normalizeCompositeJokerRanks();
  jokers.forEach((_, index) => {
    const label = document.createElement("label");
    label.textContent = `式ジョーカー${index + 1}`;
    const select = document.createElement("select");
    ["inf", ...Array.from({ length: 14 }, (_, i) => String(i))].forEach((value) => {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = value === "inf" ? "∞" : value;
      select.appendChild(option);
    });
    select.value = state.compositeJokerAssign[index] ?? "inf";
    select.addEventListener("change", () => {
      setActionError("");
      state.compositeJokerAssign[index] = select.value;
      renderCompositeZone();
    });
    label.appendChild(select);
    el.compositeJokerControls.appendChild(label);
  });
}

function renderAssist() {
  if (!state.assistEnabled) return;
  const recommendationMode = state.assistFilters.order === "recommended";
  el.assistRecommendedBtn.classList.toggle("active", recommendationMode);
  el.assistStrongBtn.classList.toggle("active", state.assistFilters.order === "strong");
  el.assistEasyBtn.classList.toggle("active", state.assistFilters.order === "weak");
  el.assistRestBtn.classList.toggle("active", state.assistFilters.target_scope === "unselected");
  el.assistRestBtn.disabled = !state.selectedCards.length;
  el.assistManyBtn.classList.toggle("hidden", recommendationMode);
  el.assistManyBtn.classList.toggle("active", state.assistFilters.limit_mode === "fifty");
  el.assistManyBtn.textContent = state.assistFilters.limit_mode === "fifty" ? "減らす" : "増やす";
  el.assistManyBtn.title = state.assistFilters.limit_mode === "fifty" ? "候補: 多め" : "候補: 少なめ";
  el.assistList.innerHTML = "";
  if (state.roomState !== "playing" || !state.hand.length) {
    el.assistList.textContent = "ゲーム開始後に候補が出ます";
    el.assistList.classList.add("empty");
    return;
  }
  if (!state.lastAssistCandidates.length) {
    el.assistList.textContent = "候補なし";
    el.assistList.classList.add("empty");
    return;
  }
  el.assistList.classList.remove("empty");
  state.lastAssistCandidates.forEach((candidate, index) => {
    const btn = document.createElement("button");
    btn.className = "assist-card";
    btn.type = "button";

    const number = document.createElement("span");
    number.className = "assist-number";
    number.textContent = candidate.visible_text || candidate.number || assistCardsText(candidate.cards, candidate.assigned_numbers);
    btn.appendChild(number);

    const tags = assistTags(candidate);
    if (tags.length) {
      const tagRow = document.createElement("span");
      tagRow.className = "assist-tags";
      tags.forEach((label) => {
        const tag = document.createElement("span");
        tag.className = "assist-tag";
        tag.textContent = label;
        tagRow.appendChild(tag);
      });
      btn.appendChild(tagRow);
    }

    btn.addEventListener("click", () => applyAssistCandidate(candidate));
    el.assistList.appendChild(btn);
  });
}

function assistTags(candidate) {
  const tags = [];
  if (candidate.kind === "composite") tags.push("合成");
  if (candidate.special_effect === "infinity") tags.push("∞");
  if (candidate.special_effect === "cut") tags.push("カット");
  if (candidate.special_effect === "revolution") tags.push("革命");
  if (candidate.field_count_match === false) tags.push("枚数注意");
  if (candidate.next_finish) tags.push("次で上がり");
  if (candidateFinishesRemaining(candidate)) tags.push("残り上がり");
  if (candidate.finishes_hand) tags.push("上がり");
  return tags;
}

function candidateFinishesRemaining(candidate) {
  if (candidate.finishes_remaining) return true;
  const selectedIds = new Set([
    ...state.selectedCards.map((card) => card.card_id),
    ...state.compositeTokens
      .filter((token) => token.kind === "card")
      .map((token) => token.card_id),
  ]);
  if (!selectedIds.size) return false;

  const remainingIds = new Set(
    state.hand
      .filter((card) => !selectedIds.has(card.card_id))
      .map((card) => card.card_id),
  );
  const usedIds = new Set([
    ...(candidate.cards || []).map((card) => card.card_id),
    ...(((candidate.composite || {}).cards) || []).map((card) => card.card_id),
  ]);
  return remainingIds.size > 0
    && remainingIds.size === usedIds.size
    && [...remainingIds].every((cardId) => usedIds.has(cardId));
}

function toggleCard(card, source = "hand") {
  setActionError("");
  if (state.compositeMode && source === "hand") {
    addCompositeCard(card);
    return;
  }
  const index = state.selectedCards.findIndex((item) => item.card_id === card.card_id);
  if (index >= 0) {
    state.selectedCards.splice(index, 1);
  } else {
    state.selectedCards.push(card);
  }
  normalizeJokerRanks();
  renderAll();
  scheduleAssist();
}

function toggleCompositeMode() {
  setActionError("");
  if (state.compositeMode) {
    clearCompositeMode();
  } else {
    state.compositeMode = true;
    state.compositeTokens = [];
    state.compositeJokerAssign = [];
  }
  renderAll();
}

function addCompositeCard(card) {
  setActionError("");
  removeCompositeCard(card.card_id);
  state.selectedCards = state.selectedCards.filter((item) => item.card_id !== card.card_id);
  state.compositeTokens.push({ kind: "card", card_id: card.card_id });
  normalizeJokerRanks();
  normalizeCompositeJokerRanks();
  renderAll();
  scheduleAssist();
}

function addCompositeOp(op) {
  setActionError("");
  if (!state.compositeMode) return;
  const last = state.compositeTokens[state.compositeTokens.length - 1];
  if (!last || last.kind !== "card") return;
  state.compositeTokens.push({ kind: "op", op });
  renderAll();
}

function removeCompositeToken(index) {
  setActionError("");
  state.compositeTokens.splice(index, 1);
  normalizeCompositeJokerRanks();
  renderAll();
}

function removeCompositeCard(cardId) {
  const index = state.compositeTokens.findIndex((token) => token.kind === "card" && token.card_id === cardId);
  if (index >= 0) state.compositeTokens.splice(index, 1);
}

function applyAssistCandidate(candidate) {
  setActionError("");
  const handById = new Map(state.hand.map((card) => [card.card_id, card]));
  state.selectedCards = (candidate.cards || []).map((card) => handById.get(card.card_id)).filter(Boolean);
  state.jokerAssignedRanks = (candidate.assigned_numbers || []).map(String);
  if (candidate.kind === "composite") {
    state.compositeMode = true;
    state.compositeTokens = ((candidate.composite && candidate.composite.tokens) || []).map((token) => ({ ...token }));
    state.compositeJokerAssign = ((candidate.composite && candidate.composite.assigned_numbers) || []).map(String);
  } else {
    clearCompositeMode();
  }
  normalizeJokerRanks();
  normalizeCompositeJokerRanks();
  scheduleAssist(0);
  renderAll();
}

function clearSelection() {
  setActionError("");
  state.selectedCards = [];
  state.jokerAssignedRanks = [];
  clearCompositeMode();
  renderAll();
  scheduleAssist();
}

function clearCompositeMode() {
  setActionError("");
  state.compositeMode = false;
  state.compositeTokens = [];
  state.compositeJokerAssign = [];
}

function normalizeJokerRanks() {
  const count = state.selectedCards.filter(isJoker).length;
  state.jokerAssignedRanks = state.jokerAssignedRanks.slice(0, count);
  while (state.jokerAssignedRanks.length < count) state.jokerAssignedRanks.push("inf");
}

function normalizeCompositeJokerRanks() {
  const count = state.compositeTokens
    .filter((token) => token.kind === "card")
    .map(cardForToken)
    .filter(isJoker).length;
  state.compositeJokerAssign = state.compositeJokerAssign.slice(0, count);
  while (state.compositeJokerAssign.length < count) state.compositeJokerAssign.push("inf");
}

function cardForToken(token) {
  return state.hand.find((card) => card.card_id === token.card_id) || token;
}

function selectedNumberText() {
  if (!state.selectedCards.length) return "";
  const parts = [];
  let jokerIndex = 0;
  for (const card of state.selectedCards) {
    if (isJoker(card)) {
      const value = state.jokerAssignedRanks[jokerIndex++] ?? "inf";
      if (value === "inf") return "";
      parts.push(value);
    } else {
      parts.push(String(card.rank));
    }
  }
  const text = parts.join("");
  return text.startsWith("0") ? "" : text;
}

function registeredPatternToValue(pattern) {
  const faceValues = { t: "10", j: "11", q: "12", k: "13" };
  const text = String(pattern || "").trim().toLowerCase();
  if (!/^[0-9tjqk]+$/.test(text)) return null;
  const value = [...text].map((char) => faceValues[char] || char).join("");
  return !value || value.startsWith("0") ? null : value;
}

function rebuildRegisteredValueSets() {
  state.registeredPrimeValues = new Set();
  state.registeredCompositeValues = new Set();
  String(el.primeText.value || "").split(/[\s,、，]+/).forEach((token) => {
    const value = registeredPatternToValue(token);
    if (value !== null) state.registeredPrimeValues.add(value);
  });
  String(el.compositeText.value || "").split(/\r?\n/).forEach((line) => {
    const left = line.split("=")[0].split("|")[0].trim();
    const token = left.split(/\s+/)[0];
    const value = registeredPatternToValue(token);
    if (value !== null) state.registeredCompositeValues.add(value);
  });
}

function selectedNumberRegistrationLabel() {
  const number = selectedNumberText();
  if (!number) return "";
  const registeredValues = state.compositeMode
    ? state.registeredCompositeValues
    : state.registeredPrimeValues;
  return registeredValues.has(number) ? "（登録済み）" : "";
}

function isHnpChallengeSelection() {
  if (!state.hnpChallengeEnabled || state.compositeMode || state.selectedCards.length < 2) return false;
  const number = selectedNumberText();
  if (!number || number === "57" || number === "1729") return false;
  return !state.registeredPrimeValues.has(number);
}

function compositeSyntaxError(tokens, cards, assigned) {
  if (!tokens.some((token) => token.kind === "op")) {
    return "素因数分解には積または指数が最低1つ必要です。";
  }
  const byId = new Map(cards.map((card) => [card.card_id, card]));
  let number = "";
  let jokerIndex = 0;
  let afterPower = false;
  const checkNumber = () => {
    if (!number) return "演算子の前後に材料札が必要です。";
    if (number.startsWith("0")) return "最上位桁が0の数は作れません。";
    if (number === "1") {
      return afterPower ? "指数は途中も含めてすべて2以上にしてください。" : "底が0または1は不可です。";
    }
    return "";
  };
  for (const token of tokens) {
    if (token.kind === "card") {
      const card = byId.get(token.card_id);
      if (!card) return "未知のカードが式に含まれています。";
      number += String(card.is_joker ? assigned[jokerIndex++] : card.rank);
    } else if (token.kind === "op" && (token.op === "×" || token.op === "^")) {
      const error = checkNumber();
      if (error) return error;
      number = "";
      afterPower = token.op === "^";
    } else {
      return "合成数の式に不正な演算子があります。";
    }
  }
  return checkNumber();
}

function setActionError(message) {
  if (!el.actionError) return;
  el.actionError.textContent = message;
  el.actionError.classList.toggle("hidden", !message);
}

function reportPlayError(message) {
  setActionError(message);
  log("error", message);
}

function playSelected() {
  setActionError("");
  if (!state.selectedCards.length) return;
  if (state.compositeMode) {
    const lastToken = state.compositeTokens[state.compositeTokens.length - 1];
    if (!lastToken || lastToken.kind !== "card") {
      reportPlayError("合成数出しゾーンに材料札で終わる式を作ってください。");
      return;
    }
    if (!selectedNumberText() || state.jokerAssignedRanks.some((value) => String(value) === "inf")) {
      reportPlayError("合成数出しでは、選択中のジョーカー値を数字にしてください。");
      return;
    }
    if (state.compositeJokerAssign.some((value) => String(value) === "inf")) {
      reportPlayError("合成数出しゾーンのジョーカー値を数字にしてください。");
      return;
    }
    const syntaxError = compositeSyntaxError(state.compositeTokens, state.hand, state.compositeJokerAssign);
    if (syntaxError) {
      reportPlayError(syntaxError);
      return;
    }
    send({
      type: "play_card",
      mode: "composite",
      selected: {
        cards: state.selectedCards,
        assigned_numbers: state.jokerAssignedRanks,
      },
      consume: {
        cards: compositeConsumeCards(),
      },
      composite: {
        tokens: state.compositeTokens,
        assigned_numbers: state.compositeJokerAssign,
      },
    });
  } else {
    send({
      type: "play_card",
      cards: state.selectedCards,
      assigned_numbers: state.jokerAssignedRanks,
      convert_kjqj: !!document.getElementById("kjqjConvert")?.checked,
    });
  }
  clearSelection();
}

function compositeConsumeCards() {
  const handById = new Map(state.hand.map((card) => [card.card_id, card]));
  return state.compositeTokens
    .filter((token) => token.kind === "card")
    .map((token) => handById.get(token.card_id))
    .filter(Boolean);
}

function scheduleAssist(delay = 220) {
  if (!state.assistEnabled) return;
  if (state.assistTimer) clearTimeout(state.assistTimer);
  state.assistRequestVersion += 1;
  const requestVersion = state.assistRequestVersion;
  state.remainingFinishExists = false;
  if (el.remainingFinishNotice) el.remainingFinishNotice.classList.add("hidden");
  state.assistTimer = setTimeout(() => requestAssist(requestVersion), delay);
}

function requestAssist(requestVersion = state.assistRequestVersion) {
  state.assistTimer = null;
  if (!state.assistEnabled) return;
  if (requestVersion !== state.assistRequestVersion) return;
  if (state.roomState !== "playing" || !state.hand.length || !state.roomJoined) return;
  send({
    type: "get_prime_assist",
    assist_request_id: requestVersion,
    selected_card_ids: state.selectedCards.map((card) => card.card_id),
    composite_card_ids: state.compositeTokens
      .filter((token) => token.kind === "card")
      .map((token) => token.card_id),
    filters: state.assistFilters,
    limit: state.assistFilters.limit_mode === "fifty" ? 50 : 10,
  });
}

function setAssistOrder(order) {
  state.assistFilters.order = order;
  scheduleAssist();
  renderAssist();
}

function toggleAssistLimit() {
  state.assistFilters.limit_mode = state.assistFilters.limit_mode === "fifty" ? "ten" : "fifty";
  scheduleAssist();
  renderAssist();
}

function toggleAssistRest() {
  state.assistFilters.target_scope = state.assistFilters.target_scope === "unselected" ? "all" : "unselected";
  scheduleAssist();
  renderAssist();
}

function initializeCardDesign() {
  const select = document.getElementById("cardDesignSelect");
  if (!select) return;

  try {
    if (localStorage.getItem(CARD_DESIGN_KEY) === "divisibility") {
      select.value = "divisibility";
    }
  } catch {
    // The selector still works for this page if storage is unavailable.
  }

  document.body.dataset.cardDesign = select.value;
  select.addEventListener("change", () => {
    document.body.dataset.cardDesign = select.value;
    try {
      localStorage.setItem(CARD_DESIGN_KEY, select.value);
    } catch {
      // Keep the current setting even if storage is unavailable.
    }
  });
}

function cardButton(card, options = {}) {
  const btn = document.createElement(options.staticOnly ? "div" : "button");
  btn.className = `playing-card ${isRedSuit(card.suit) ? "red" : ""}`;
  if (!isJoker(card)) {
    const rank = Number(card.rank);
    btn.dataset.mod3 = String(rank % 3);
    if ([1, 3, 7, 9, 11, 13].includes(rank)) btn.dataset.primeEnding = "";
  }
  if (options.field) btn.classList.add("field-card");
  if (!options.staticOnly) btn.type = "button";
  const suit = document.createElement("span");
  suit.className = "suit";
  suit.textContent = suitLabel(card);
  const rank = document.createElement("span");
  rank.className = "rank";
  rank.textContent = rankLabel(card);
  btn.append(suit, rank);
  return btn;
}

function suitLabel(card) {
  if (isJoker(card)) return "☆";
  return { H: "♥", D: "♦", S: "♠", C: "♣" }[card.suit] || card.suit || "";
}

function rankLabel(card) {
  if (isJoker(card)) return "X";
  return { 1: "A", 10: "T", 11: "J", 12: "Q", 13: "K" }[Number(card.rank)] || String(card.rank);
}

function isJoker(card) {
  return card?.is_joker || card?.suit === "X";
}

function isRedSuit(suit) {
  return suit === "H" || suit === "D";
}

function assistCardsText(cards = [], assigned = []) {
  let jokerIndex = 0;
  return cards
    .map((card) => {
      if (!isJoker(card)) return rankLabel(card);
      const value = assigned[jokerIndex++] ?? "?";
      return value === "inf" ? "X" : `X=${value}`;
    })
    .join("");
}

function tokensToText(tokens = [], assigned = []) {
  const handById = new Map(state.hand.map((card) => [card.card_id, card]));
  let jokerIndex = 0;
  return tokens
    .map((token) => {
      if (token.kind === "op") return token.op === "*" ? "×" : token.op;
      const card = handById.get(token.card_id) || token;
      if (!isJoker(card)) return rankLabel(card);
      const value = assigned[jokerIndex++] ?? "?";
      return `X=${value}`;
    })
    .join(" ");
}

function isMyTurn() {
  return Boolean(state.currentTurn && state.playerName && state.currentTurn === state.playerName && state.roomState === "playing");
}

function switchChatMode(mode) {
  if (!['room', 'global', 'match'].includes(mode)) return;
  if (mode === "match" && !isTournamentRoom()) return;
  state.chatMode = mode;
  if (mode === "room") state.tournamentLobbyUnreadCount = 0;
  if (mode === "match") state.tournamentMatchUnreadCount = 0;
  if (mode === "global" && state.globalChatSubscribed) state.globalUnreadCount = 0;
  renderChat();
}

function enableGlobalChat() {
  if (!state.connected || !state.roomJoined || state.globalChatJoining || state.globalChatSubscribed) return;
  state.globalChatJoining = true;
  send({ type: "join_global_chat" });
  renderChat();
}

function sendGlobalTemplate(templateKey) {
  if (!state.globalChatSubscribed || !templateKey) return;
  send({ type: "global_chat", template_key: templateKey });
}

function renderChat() {
  const tournament = state.roomJoined && isTournamentRoom();
  if ((tournament && state.chatMode === "global") || (!tournament && state.chatMode === "match")) state.chatMode = "room";
  const matchChat = tournament && state.chatMode === "match";
  el.globalChatTab.classList.toggle("hidden", tournament);
  el.tournamentChatTab?.classList.toggle("hidden", !tournament);
  if (el.chatPanelTitle) el.chatPanelTitle.textContent = "チャット";
  if (el.roomChatTabLabel) el.roomChatTabLabel.textContent = tournament ? "ロビー" : "部屋";
  el.tournamentChatTab?.classList.toggle("active", matchChat);
  el.tournamentChatTab?.setAttribute("aria-selected", String(matchChat));
  el.tournamentMatchLogBox?.classList.toggle("hidden", !matchChat);
  for (const [badge, count, selected] of [
    [el.tournamentLobbyUnreadBadge, state.tournamentLobbyUnreadCount, state.chatMode === "room"],
    [el.tournamentMatchUnreadBadge, state.tournamentMatchUnreadCount, matchChat],
  ]) {
    if (!badge) continue;
    badge.classList.toggle("hidden", !tournament || !count || selected);
    badge.textContent = count > 9 ? "9+" : String(count);
  }
  const isGlobal = state.chatMode === "global";
  el.roomChatTab.classList.toggle("active", !isGlobal && !matchChat);
  el.globalChatTab.classList.toggle("active", isGlobal);
  el.roomChatTab.setAttribute("aria-selected", String(!isGlobal && !matchChat));
  el.globalChatTab.setAttribute("aria-selected", String(isGlobal));
  el.globalUnreadBadge.classList.toggle("hidden", state.globalUnreadCount === 0 || isGlobal);
  el.globalUnreadBadge.textContent = state.globalUnreadCount > 9 ? "9+" : String(state.globalUnreadCount);

  const showGate = isGlobal && !state.globalChatSubscribed;
  el.globalChatGate.classList.toggle("hidden", !showGate);
  el.globalQuickMessages.classList.toggle("hidden", !isGlobal || !state.globalChatSubscribed);
  el.chatComposer.classList.toggle("hidden", showGate);
  el.roomLogBox.classList.toggle("hidden", isGlobal || matchChat);
  el.globalLogBox.classList.toggle("hidden", !isGlobal || !state.globalChatSubscribed);

  el.enableGlobalChatBtn.disabled = !state.connected || !state.roomJoined || state.globalChatJoining;
  el.enableGlobalChatBtn.textContent = state.globalChatJoining
    ? "接続しています…"
    : "注意事項を確認して表示する";
  const matchCanSend = state.roomState === "playing" && !!state.tournamentOwnMatch?.match_id;
  el.chatInput.placeholder = matchChat
    ? matchCanSend ? "対戦相手へのメッセージ" : "対戦終了後は履歴を閲覧できます"
    : isGlobal
    ? `${CONFIG.productName}全体へのメッセージ`
    : state.roomJoined && isTournamentRoom()
      ? "大会ロビーへのメッセージ"
      : "部屋へのメッセージ";
  el.chatInput.disabled = matchChat && !matchCanSend;
  el.chatBtn.disabled = (isGlobal && !state.globalChatSubscribed) || (matchChat && !matchCanSend);
}

function sendChat() {
  const message = el.chatInput.value.trim();
  if (!message) return;
  if (state.chatMode === "match" && isTournamentRoom()) {
    if (state.roomState !== "playing" || !state.tournamentOwnMatch?.match_id) return;
    send({ type: "tournament_match_chat", match_id: state.tournamentOwnMatch.match_id, message });
    el.chatInput.value = "";
    return;
  }
  const type = state.chatMode === "global"
    ? "global_chat"
    : state.roomJoined && isTournamentRoom()
      ? "tournament_lobby_chat"
      : "chat";
  send({ type, message });
  el.chatInput.value = "";
}

function send(payload) {
  if (["join_room", "tournament_register", "create_recruitment"].includes(payload.type)) {
    payload = { ...payload, publish_name: state.publishName };
  }
  const gameAction = ["play_card", "draw_card", "pass"].includes(payload.type);
  if (gameAction) setActionError("");
  if (!state.ws || state.ws.readyState !== WebSocket.OPEN) {
    if (gameAction) setActionError("サーバーへの再接続を待ってから操作してください。");
    log("error", "まだサーバーに接続できていません。");
    return;
  }
  state.ws.send(JSON.stringify(payload));
}

function setConnection(kind, label, detail) {
  el.connectionDot.className = "dot";
  if (kind === "online") el.connectionDot.classList.add("online");
  if (kind === "error") el.connectionDot.classList.add("error");
  el.connectionLabel.textContent = label;
  el.serverLabel.textContent = detail;
  el.serverLabel.classList.toggle("hidden", kind !== "error");
  el.connectionStatus?.classList.toggle("is-error", kind === "error");
  if (el.roomConnectionStatus) {
    el.roomConnectionStatus.textContent = kind === "error" ? `${label}。${detail}` : label;
    el.roomConnectionStatus.classList.toggle("hidden", kind === "online");
  }
}

function largestPrimeShareHref(action) {
  if (!CONFIG.features.largestPrimeShare || action?.kind !== "share_largest_prime") return "";
  const primeValue = String(action.prime_value || "");
  if (!/^\d+$/.test(primeValue)) return "";
  const shareHashtag = String(CONFIG.shareHashtag || "").trim();
  const shareText = `${CONFIG.productName}で ${primeValue} を出しました！${shareHashtag ? ` #${shareHashtag}` : ""}`;
  const params = new URLSearchParams({
    text: shareText,
    url: CONFIG.shareUrl,
  });
  return `https://twitter.com/intent/tweet?${params.toString()}`;
}

function log(sender, message, target = el.roomLogBox, action = null) {
  if (!target) return;
  const line = document.createElement("div");
  line.className = "log-line";
  const strong = document.createElement("strong");
  strong.textContent = sender;
  line.append(strong, document.createTextNode(`: ${message}`));
  const shareHref = largestPrimeShareHref(action);
  if (shareHref) {
    const link = document.createElement("a");
    link.className = "chat-action-link";
    link.href = shareHref;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = "Xで共有";
    line.append(document.createTextNode(" "), link);
  }
  target.prepend(line);
}

function logTournamentMatch(sender, message, action = null) {
  log(sender, message, el.tournamentMatchLogBox || el.roomLogBox, action);
  if (state.chatMode !== "match") state.tournamentMatchUnreadCount += 1;
}

function logGlobalSystem(message) {
  const line = document.createElement("div");
  line.className = "log-line global-chat-system";
  line.textContent = message;
  el.globalLogBox.prepend(line);
}

function logGlobalChat(message) {
  const line = document.createElement("div");
  line.className = "log-line global-chat-line";
  const meta = document.createElement("div");
  meta.className = "global-chat-meta";

  if (message.room_badge) {
    const roomBadge = document.createElement("span");
    roomBadge.className = "global-room-badge";
    if (["advanced", "classic", "plus", "neutral"].includes(message.room_tone)) {
      roomBadge.classList.add(message.room_tone);
    }
    roomBadge.textContent = message.room_badge;
    meta.append(roomBadge);
  }
  if (message.template_badge) {
    const templateBadge = document.createElement("span");
    templateBadge.className = "global-template-badge";
    templateBadge.textContent = message.template_badge;
    meta.append(templateBadge);
  }

  const sender = document.createElement("strong");
  sender.textContent = message.sender || "プレイヤー";
  const body = document.createElement("div");
  body.className = "global-chat-message";
  body.textContent = message.message || "";
  meta.append(sender);
  line.append(meta, body);
  el.globalLogBox.prepend(line);
}

function logScoreRecord(lines, target = el.roomLogBox, conversionNotes = []) {
  if (!target || !lines.length) return;
  const entry = document.createElement("details");
  entry.className = "log-line score-record";
  entry.open = true;

  const summary = document.createElement("summary");
  summary.textContent = "数譜";
  entry.appendChild(summary);

  const pre = document.createElement("pre");
  pre.textContent = lines.join("\n");
  entry.appendChild(pre);
  appendConversionNotes(entry, conversionNotes);

  target.prepend(entry);
  if (target === el.tournamentMatchLogBox) {
    if (state.chatMode !== "match") state.tournamentMatchUnreadCount += 1;
  }
}

async function copyKifuText(text, status) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
    } else {
      const textarea = document.createElement("textarea");
      textarea.value = text;
      textarea.setAttribute("readonly", "");
      textarea.className = "clipboard-fallback";
      document.body.appendChild(textarea);
      textarea.select();
      const copied = document.execCommand("copy");
      textarea.remove();
      if (!copied) throw new Error("copy failed");
    }
    status.textContent = "コピーしました";
  } catch {
    status.textContent = "コピーできませんでした。本文を選択してコピーしてください。";
  }
}

function downloadKifuText(text, filename) {
  const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = String(filename || "turn-alternation-kifu.txt")
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "-");
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

function logTurnAlternationSeriesRecord(message, target = el.roomLogBox) {
  const text = String(message.text || "");
  if (!target || !text) return;
  const entry = document.createElement("details");
  entry.className = "log-line score-record turn-alternation-series-record";
  entry.open = true;

  const summary = document.createElement("summary");
  summary.textContent = `手番交互・全${message.game_count || 0}局の数譜`;
  const actions = document.createElement("div");
  actions.className = "score-record-actions";
  const copyButton = document.createElement("button");
  copyButton.type = "button";
  copyButton.className = "ghost-button compact";
  copyButton.textContent = "まとめてコピー";
  const downloadButton = document.createElement("button");
  downloadButton.type = "button";
  downloadButton.className = "ghost-button compact";
  downloadButton.textContent = "テキスト保存";
  const status = document.createElement("span");
  status.className = "score-record-action-status";
  status.setAttribute("role", "status");
  copyButton.addEventListener("click", () => copyKifuText(text, status));
  downloadButton.addEventListener("click", () => downloadKifuText(text, message.filename));
  actions.append(copyButton, downloadButton, status);

  const pre = document.createElement("pre");
  pre.textContent = text;
  entry.append(summary, actions, pre);
  appendConversionNotes(entry, (message.games || []).flatMap(game =>
    (game.conversion_notes || []).map(note => `第${game.game_number}局 ${note}`)));
  target.prepend(entry);
}

function appendConversionNotes(entry, notes) {
  if (!notes?.length) return;
  const paragraph = document.createElement("p");
  paragraph.className = "conversion-notes";
  paragraph.textContent = notes.join(" / ");
  entry.appendChild(paragraph);
}

function logTournamentScoreRecord(message) {
  if (!el.roomLogBox || !(message.lines || []).length) return;
  const entry = document.createElement("details");
  entry.className = "log-line score-record tournament-score-record";
  const summary = document.createElement("summary");
  const round = message.round_no ? `第${message.round_no}ラウンド ` : "";
  const players = message.player1_name && message.player2_name
    ? `${message.player1_name} vs ${message.player2_name}`
    : "対戦";
  summary.textContent = `${round}${players}・数譜${message.winner ? `（勝者 ${message.winner}）` : ""}`;
  const pre = document.createElement("pre");
  pre.textContent = message.lines.join("\n");
  entry.append(summary, pre);
  appendConversionNotes(entry, message.conversion_notes);
  el.roomLogBox.prepend(entry);
}
