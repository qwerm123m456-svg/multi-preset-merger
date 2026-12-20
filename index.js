/**
 * Multi-Preset Merger (多预设无冲突叠加器) v2.0.0 — System Architecture & Studio UI Edition
 * Purpose-built for TauriTavern v2.5.1+ & SillyTavern 1.19+ (Android / iOS / Desktop)
 *
 * v2.0.0 Architectural Capabilities:
 * 1. 5-Zone Nearest-Anchor Semantic Topology (`top_preamble` -> `char_lore` -> `pre_history` -> `post_history` -> `assistant_tail`):
 *    Overlay prompts stay in their intended semantic zone (e.g. preambles before `worldInfoBefore` stay at the top instead of
 *    sliding down below `dialogueExamples`).
 * 2. Trailing Assistant Prefill & Dual-CoT (`<think>`) Arbitrator:
 *    - Peels trailing `role: "assistant"` prefill messages from BOTH base and overlay presets into the final `assistant_tail` zone
 *      so subsequent `system`/`user` overlay prompts (e.g. status-bar rules) NEVER land *after* an assistant prefill and break continuation.
 *    - Arbitrates competing trailing `assistant` prefills (keeps the `👑` parameter-base prefill active and auto-mutes secondary
 *      competing `<think>` prefills as optional backups to prevent double-`<think>` tag corruption).
 * 3. Multi-Dimensional Semantic Diagnostics (`diagnostics`):
 *    Detects sampling divergence (`temperature`, `squash_system_messages` conflicts critical for Claude/Gemini proxies, competing
 *    top-level `assistant_prefill`, character-card `forbid_overrides` exposure) and estimates character/token weight per layer.
 * 4. Full Non-Destructive Layer Lifecycle + Persistent Recipe Book:
 *    - Live Layer Switcher, Sub-Prompt AND Sub-Regex Toggles, 1-Tap Reset to Default Sub-Switches, and 1-Tap Clean Layer Uninstall (`🗑️`).
 *    - Save & load reusable multi-preset Recipes (`extensionSettings.multi_preset_merger.recipes` + `localStorage` backup).
 * 5. Two-Row Mobile-First Card Ergonomics (full preset titles on 360px phones) + Adaptive Light/Dark `color-mix` Theme Engine.
 */

const EXTENSION_KEY = 'multi_preset_merger';
const DIVIDER_ID_PREFIX = 'mpm-div-';
const LOCAL_RECIPE_STORAGE_KEY = 'tauritavern_mpm_recipes_v2';

const SENSITIVE_CONNECTION_FIELDS = [
    'reverse_proxy',
    'proxy_password',
    'custom_url',
    'additional_parameters_by_source',
    'custom_include_body',
    'custom_exclude_body',
    'custom_include_headers',
    'custom_claude_prompt_caching',
    'custom_openai_responses_websocket',
    'vertexai_region',
    'vertexai_express_project_id',
    'azure_base_url',
    'azure_deployment_name',
    'workers_ai_account_id',
];

const PURE_MARKERS = new Set([
    'agentSystemPrompt',
    'dialogueExamples',
    'chatHistory',
    'agentTask',
    'agentResults',
    'worldInfoAfter',
    'worldInfoBefore',
    'charDescription',
    'charPersonality',
    'scenario',
    'personaDescription',
]);

// Early world/character markers used to distinguish top-level system preambles from pre-history bridge prompts
const EARLY_CHAR_LORE_MARKERS = new Set([
    'worldInfoBefore',
    'personaDescription',
    'charDescription',
    'charPersonality',
    'scenario',
]);

const AGENT_MARKER_SPECS = {
    agentSystemPrompt: { name: 'Agent System Prompt', role: 'system' },
    agentTask: { name: 'Agent Task', role: 'user' },
    agentResults: { name: 'Agent Results', role: 'system' },
};

const CONTENT_SYSTEM_IDS = new Set([
    'main',
    'nsfw',
    'jailbreak',
    'enhanceDefinitions',
]);

const STOCK_BOILERPLATES = new Set([
    "Write {{char}}'s next reply in a fictional chat between {{charIfNotGroup}} and {{user}}.",
    "Write {{char}}'s next reply in a fictional chat between {{char}} and {{user}}.",
    "If you have more knowledge of {{char}}, add to the character's lore and personality to enhance them but keep the Character Sheet's definitions absolute.",
]);

const DEFAULT_SYSTEM_PROMPTS = [
    { identifier: 'agentSystemPrompt', name: 'Agent System Prompt', system_prompt: true, role: 'system', content: '', marker: true },
    { identifier: 'main', name: 'Main Prompt', system_prompt: true, role: 'system', content: "Write {{char}}'s next reply in a fictional chat between {{charIfNotGroup}} and {{user}}." },
    { identifier: 'nsfw', name: 'Auxiliary Prompt', system_prompt: true, role: 'system', content: '' },
    { identifier: 'dialogueExamples', name: 'Chat Examples', system_prompt: true, marker: true },
    { identifier: 'jailbreak', name: 'Post-History Instructions', system_prompt: true, role: 'system', content: '' },
    { identifier: 'chatHistory', name: 'Chat History', system_prompt: true, marker: true },
    { identifier: 'agentTask', name: 'Agent Task', system_prompt: true, role: 'user', content: '', marker: true },
    { identifier: 'agentResults', name: 'Agent Results', system_prompt: true, role: 'system', content: '', marker: true },
    { identifier: 'worldInfoAfter', name: 'World Info (after)', system_prompt: true, marker: true },
    { identifier: 'worldInfoBefore', name: 'World Info (before)', system_prompt: true, marker: true },
    { identifier: 'enhanceDefinitions', name: 'Enhance Definitions', system_prompt: true, role: 'system', content: "If you have more knowledge of {{char}}, add to the character's lore and personality to enhance them but keep the Character Sheet's definitions absolute.", marker: false },
    { identifier: 'charDescription', name: 'Char Description', system_prompt: true, marker: true },
    { identifier: 'charPersonality', name: 'Char Personality', system_prompt: true, marker: true },
    { identifier: 'scenario', name: 'Scenario', system_prompt: true, marker: true },
    { identifier: 'personaDescription', name: 'Persona Description', system_prompt: true, marker: true },
];

function deepClone(obj) {
    if (typeof structuredClone === 'function') {
        try {
            return structuredClone(obj);
        } catch {
            // Fallback
        }
    }
    return JSON.parse(JSON.stringify(obj));
}

function generateUuid() {
    try {
        const ctx = typeof window !== 'undefined' ? window.SillyTavern?.getContext?.() : null;
        if (typeof ctx?.uuidv4 === 'function') {
            return ctx.uuidv4();
        }
    } catch {
        // Fallback
    }
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
        return crypto.randomUUID();
    }
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
        const r = (Math.random() * 16) | 0;
        const v = c === 'x' ? r : (r & 0x3) | 0x8;
        return v.toString(16);
    });
}

function isPlainObject(v) {
    return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function parseJsonTextSafe(rawText) {
    const cleaned = String(rawText ?? '').replace(/^\uFEFF/, '').trim();
    if (!cleaned) {
        throw new Error('文件内容为空');
    }
    return JSON.parse(cleaned);
}

function sanitizePresetNameLocal(rawName) {
    const cleaned = String(rawName ?? '')
        .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
        .replace(/\s+/g, ' ')
        .trim();
    return cleaned || `叠加预设_${Date.now().toString().slice(-4)}`;
}

function estimateTokenCountRough(text) {
    const str = String(text || '');
    if (!str) return 0;
    let cjk = 0;
    let other = 0;
    for (let i = 0; i < str.length; i++) {
        const code = str.charCodeAt(i);
        if (code >= 0x2E80 && code <= 0x9FFF) cjk += 1;
        else other += 1;
    }
    return Math.ceil(cjk * 0.75 + other * 0.28);
}

function isMergerDividerPrompt(prompt) {
    if (!isPlainObject(prompt)) return false;
    if (typeof prompt.identifier === 'string' && prompt.identifier.startsWith(DIVIDER_ID_PREFIX)) {
        return true;
    }
    if (typeof prompt.name === 'string' && prompt.name.startsWith('━━ 📁 [') && !String(prompt.content || '').trim()) {
        return true;
    }
    return false;
}

function hasNonEmptySensitiveValue(val) {
    if (val === undefined || val === null || val === '' || val === false) return false;
    if (Array.isArray(val)) return val.length > 0;
    if (isPlainObject(val)) return Object.keys(val).length > 0;
    return true;
}

function normalizeInputPreset(rawInput, fallbackName = '未命名预设') {
    if (typeof rawInput === 'string') {
        rawInput = parseJsonTextSafe(rawInput);
    }
    if (!isPlainObject(rawInput)) {
        throw new Error(`预设 "${fallbackName}" 不是有效的 JSON 对象`);
    }

    let data = deepClone(rawInput);

    if (data.format === 'dsh-preset-enhance' && isPlainObject(data.preset?.data)) {
        const outerName = data.metadata?.name;
        const outerRegex = data.extensions?.regex_scripts;
        data = data.preset.data;
        if (outerName && !data.name) data.name = outerName;
        if (Array.isArray(outerRegex) && !Array.isArray(data.extensions?.regex_scripts)) {
            data.extensions = isPlainObject(data.extensions) ? data.extensions : {};
            data.extensions.regex_scripts = outerRegex;
        }
    } else if (!Array.isArray(data.prompts) && isPlainObject(data.preset) && Array.isArray(data.preset.prompts)) {
        data = data.preset;
    } else if (!Array.isArray(data.prompts) && isPlainObject(data.data) && Array.isArray(data.data.prompts)) {
        data = data.data;
    }

    if (!Array.isArray(data.prompts) || data.prompts.length === 0) {
        if (data.main_prompt || data.nsfw_prompt || data.jailbreak_prompt || typeof data.temp_openai !== 'undefined') {
            data.prompts = deepClone(DEFAULT_SYSTEM_PROMPTS);
            if (typeof data.main_prompt === 'string') {
                const p = data.prompts.find(x => x.identifier === 'main');
                if (p) p.content = data.main_prompt;
                delete data.main_prompt;
            }
            if (typeof data.nsfw_prompt === 'string') {
                const p = data.prompts.find(x => x.identifier === 'nsfw');
                if (p) p.content = data.nsfw_prompt;
                delete data.nsfw_prompt;
            }
            if (typeof data.jailbreak_prompt === 'string') {
                const p = data.prompts.find(x => x.identifier === 'jailbreak');
                if (p) p.content = data.jailbreak_prompt;
                delete data.jailbreak_prompt;
            }
        } else {
            throw new Error(`文件 "${fallbackName}" 中未检测到有效的酒馆对话补全预设 (缺少 prompts 数组)`);
        }
    }

    const dividerIds = new Set();
    data.prompts = data.prompts.filter((p) => {
        if (!isPlainObject(p)) return false;
        if (isMergerDividerPrompt(p)) {
            if (p.identifier) dividerIds.add(p.identifier);
            return false;
        }
        return true;
    });

    data.prompts.forEach((p) => {
        if (!p.identifier || typeof p.identifier !== 'string') {
            p.identifier = generateUuid();
        }
    });

    if (dividerIds.size > 0 && Array.isArray(data.prompt_order)) {
        for (const slot of data.prompt_order) {
            if (isPlainObject(slot) && Array.isArray(slot.order)) {
                slot.order = slot.order.filter(o => isPlainObject(o) && !dividerIds.has(o.identifier));
            }
        }
    }

    if (!data.name) {
        data.name = fallbackName;
    }

    return data;
}

function extractActiveOrder(preset) {
    const validIds = new Set((preset.prompts || []).map(p => p.identifier));
    let rawOrder = null;

    if (Array.isArray(preset.prompt_order) && preset.prompt_order.length > 0) {
        const cleanSlots = preset.prompt_order.filter(x => isPlainObject(x));
        if (cleanSlots.length > 0 && typeof cleanSlots[0].identifier === 'string' && !Array.isArray(cleanSlots[0].order)) {
            rawOrder = cleanSlots;
        } else {
            const slot100001 = cleanSlots.find(x => Number(x.character_id) === 100001 && Array.isArray(x.order) && x.order.length > 0);
            const slot100000 = cleanSlots.find(x => Number(x.character_id) === 100000 && Array.isArray(x.order) && x.order.length > 0);
            if (slot100001) {
                rawOrder = slot100001.order;
            } else if (slot100000) {
                rawOrder = slot100000.order;
            } else {
                const withOrders = cleanSlots.filter(x => Array.isArray(x.order) && x.order.length > 0);
                if (withOrders.length > 0) {
                    withOrders.sort((a, b) => b.order.length - a.order.length);
                    rawOrder = withOrders[0].order;
                }
            }
        }
    }

    if (!Array.isArray(rawOrder) || rawOrder.length === 0) {
        rawOrder = (preset.prompts || []).map(p => ({
            identifier: p.identifier,
            enabled: p.enabled !== undefined ? Boolean(p.enabled) : true,
        }));
    }

    const seen = new Set();
    const cleaned = [];
    for (const item of rawOrder) {
        if (!isPlainObject(item) || typeof item.identifier !== 'string' || !item.identifier) continue;
        if (!validIds.has(item.identifier) || seen.has(item.identifier)) continue;
        seen.add(item.identifier);
        cleaned.push({
            identifier: item.identifier,
            enabled: item.enabled !== undefined ? Boolean(item.enabled) : true,
        });
    }
    return cleaned;
}

function extractRegexList(preset) {
    const list = [];
    const ext = preset?.extensions;
    if (!isPlainObject(ext)) return list;

    if (Array.isArray(ext.regex_scripts)) {
        for (const r of ext.regex_scripts) {
            if (isPlainObject(r)) list.push(deepClone(r));
        }
    }
    if (Array.isArray(ext.RegexBinding)) {
        for (const r of ext.RegexBinding) {
            if (isPlainObject(r)) list.push(deepClone(r));
        }
    } else if (isPlainObject(ext.RegexBinding) && Array.isArray(ext.RegexBinding.scripts)) {
        for (const r of ext.RegexBinding.scripts) {
            if (isPlainObject(r)) list.push(deepClone(r));
        }
    }
    return list;
}

function canonicalizeAgentMarker(promptObj, identifier) {
    const spec = AGENT_MARKER_SPECS[identifier];
    if (!spec) return promptObj;
    const allowedRoles = new Set(['system', 'user', 'assistant']);
    const normalizedRole = allowedRoles.has(String(promptObj.role || '').trim().toLowerCase())
        ? String(promptObj.role).trim().toLowerCase()
        : spec.role;

    const clean = {
        ...promptObj,
        identifier,
        name: spec.name,
        role: normalizedRole,
        content: '',
        system_prompt: true,
        marker: true,
    };
    delete clean.forbid_overrides;
    delete clean.injection_position;
    delete clean.injection_depth;
    delete clean.injection_order;
    delete clean.injection_trigger;
    delete clean.attach_role;
    delete clean.attach_index;
    delete clean.attach_side;
    return clean;
}

function normalizeTextSignature(role, content) {
    const cleanText = String(content || '').replace(/\r\n/g, '\n').trim();
    if (!cleanText) return '';
    return `${String(role || 'system').toLowerCase()}::${cleanText}`;
}

function formatPrefixedName(rawName, label, enablePrefix) {
    const cleanRaw = String(rawName || '提示词').trim();
    if (!enablePrefix) return cleanRaw;
    if (cleanRaw.startsWith(`[${label}]`) || /^\[[^\]]{1,32}\]\s/.test(cleanRaw)) {
        return cleanRaw;
    }
    return `[${label}] ${cleanRaw}`;
}

/**
 * Identifies the set of prompt identifiers that form a preset's trailing `role: "assistant"` prefill tail
 * (located after `chatHistory`, with `injection_position !== 1`, and with NO enabled non-assistant content prompt after them).
 */
function detectTrailingAssistantPrefillIds(ordList, promptMap) {
    const chatIdx = ordList.findIndex(o => o.identifier === 'chatHistory');
    if (chatIdx === -1) return new Set();

    const tailIds = new Set();
    for (let i = ordList.length - 1; i > chatIdx; i--) {
        const ord = ordList[i];
        const p = promptMap.get(ord.identifier);
        if (!p) continue;
        if (PURE_MARKERS.has(p.identifier) || p.marker === true) continue;
        if (Number(p.injection_position) === 1) continue; // in-chat @D prompt, not tail

        const hasText = Boolean(String(p.content || '').trim());
        const role = String(p.role || 'system').toLowerCase();

        if (role === 'assistant' && hasText) {
            tailIds.add(p.identifier);
        } else if (ord.enabled && hasText) {
            // Hit an active system/user instruction after chatHistory -> anything before it is NOT a final assistant prefill
            break;
        }
    }
    return tailIds;
}

/**
 * Core conflict-free multi-preset merge & semantic arbitration engine (v2.0.0).
 */
function mergePresetsEngine(sources, options = {}) {
    const activeSources = (sources || []).filter(s => s && s.enabled !== false);
    if (activeSources.length === 0) {
        throw new Error('请至少添加并勾选 1 个需要合并的预设');
    }

    const defaultJoined = activeSources.map(s => s.label).join('+').slice(0, 36);
    const opts = {
        mergedName: sanitizePresetNameLocal(options.mergedName || `叠加_${defaultJoined}`),
        alignByChatHistory: options.alignByChatHistory !== false,
        arbitrateAssistantPrefill: options.arbitrateAssistantPrefill !== false,
        dedupIdenticalContent: options.dedupIdenticalContent !== false,
        stabilizeDepthOrder: options.stabilizeDepthOrder !== false,
        stripSensitiveFields: options.stripSensitiveFields !== false,
        prefixPromptNames: options.prefixPromptNames !== false,
        insertLayerDividers: options.insertLayerDividers !== false,
        includeDisabledPrompts: options.includeDisabledPrompts !== false,
        mergeRegexScripts: options.mergeRegexScripts !== false,
        mergeTavernHelper: options.mergeTavernHelper !== false,
    };

    const normalizedSources = activeSources.map((src, idx) => ({
        ...src,
        index: idx,
        label: String(src.label || `预设${idx + 1}`).trim(),
        preset: normalizeInputPreset(src.rawData, src.label || `预设${idx + 1}`),
    }));

    const paramBaseIndex = Math.max(0, normalizedSources.findIndex(s => s.isParamBase));
    const paramBaseSource = normalizedSources[paramBaseIndex];
    const skeletonSource = normalizedSources[0];

    const merged = deepClone(paramBaseSource.preset);
    merged.name = opts.mergedName;

    const stats = {
        sourceCount: normalizedSources.length,
        totalCustomPrompts: 0,
        estimatedActiveTokens: 0,
        remappedIds: 0,
        dedupedMarkers: 0,
        dedupedContents: 0,
        convertedSystemSlots: 0,
        skippedEmptySystemSlots: 0,
        stabilizedDepthInjections: 0,
        arbitratedPrefills: 0,
        strippedSensitiveCount: 0,
        mergedRegexCount: 0,
        dedupedRegexCount: 0,
        mergedHelperScripts: 0,
    };

    const diagnostics = [];

    // Compare sampling & formatting flags across sources for architectural diagnostics
    if (normalizedSources.length >= 2) {
        const temps = normalizedSources
            .map(s => Number(s.preset.temp_openai))
            .filter(n => Number.isFinite(n));
        if (temps.length >= 2 && (Math.max(...temps) - Math.min(...temps) >= 0.35)) {
            diagnostics.push(`各预设温度差异较大（${Math.min(...temps)} ~ ${Math.max(...temps)}），当前已采用「👑 ${paramBaseSource.label}」的温度 ${paramBaseSource.preset.temp_openai ?? 1}`);
        }
        const squashSet = new Set(normalizedSources
            .filter(s => typeof s.preset.squash_system_messages === 'boolean')
            .map(s => s.preset.squash_system_messages));
        if (squashSet.size > 1) {
            diagnostics.push(`各预设的「压缩连续 System 消息 (squash_system_messages)」开关不一致，当前跟随「👑 ${paramBaseSource.label}」设为 ${Boolean(paramBaseSource.preset.squash_system_messages) ? '开启' : '关闭'}`);
        }
        const topPrefills = normalizedSources.filter(s => Boolean(String(s.preset.assistant_prefill || '').trim()));
        if (topPrefills.length >= 2) {
            diagnostics.push(`检测到 ${topPrefills.length} 个预设均带有顶层 assistant_prefill 字符串，已保留「👑 ${paramBaseSource.label}」的预填充避免拼接乱码`);
        }
    }

    if (opts.stripSensitiveFields && paramBaseSource.sourceType !== 'installed') {
        for (const field of SENSITIVE_CONNECTION_FIELDS) {
            if (hasNonEmptySensitiveValue(merged[field])) {
                delete merged[field];
                stats.strippedSensitiveCount += 1;
            }
        }
    }

    const finalPromptsMap = new Map();
    const usedIdentifiers = new Set();
    const seenContentSignatures = new Set();
    const usedDepthOrders = new Map();
    const layersMeta = [];
    const sourceSubLayers = new Map();

    const reserveId = (desiredId, allowRemap = true) => {
        if (desiredId && !usedIdentifiers.has(desiredId)) {
            usedIdentifiers.add(desiredId);
            return { id: desiredId, remapped: false };
        }
        if (!allowRemap) {
            usedIdentifiers.add(desiredId);
            return { id: desiredId, remapped: false };
        }
        let nextId = generateUuid();
        while (usedIdentifiers.has(nextId)) {
            nextId = generateUuid();
        }
        usedIdentifiers.add(nextId);
        stats.remappedIds += 1;
        return { id: nextId, remapped: true };
    };

    const registerAndStabilizeDepthOrder = (prompt, isOverlayLayer) => {
        if (Number(prompt.injection_position) !== 1) return;
        const depth = Number.isFinite(Number(prompt.injection_depth)) ? Number(prompt.injection_depth) : 4;
        let orderNum = Number.isFinite(Number(prompt.injection_order)) ? Number(prompt.injection_order) : 100;

        if (!usedDepthOrders.has(depth)) {
            usedDepthOrders.set(depth, new Set());
        }
        const depthSet = usedDepthOrders.get(depth);

        if (opts.stabilizeDepthOrder && isOverlayLayer && depthSet.has(orderNum)) {
            while (depthSet.has(orderNum)) {
                orderNum += 1;
            }
            prompt.injection_order = orderNum;
            stats.stabilizedDepthInjections += 1;
        }
        depthSet.add(orderNum);
    };

    const initSourceLayerBuckets = (src, isFirstSkeleton) => {
        const prevLayers = src.preset?.extensions?.[EXTENSION_KEY]?.layers;
        if (Array.isArray(prevLayers) && prevLayers.length > 0) {
            const oldPromptOwner = new Map();
            const oldRegexOwner = new Map();
            const buckets = prevLayers.map((pl, j) => {
                const b = {
                    id: pl.id || generateUuid(),
                    label: String(pl.label || `${src.label}_${j + 1}`),
                    isSkeleton: isFirstSkeleton && j === 0,
                    enabled: pl.enabled !== false,
                    promptIds: [],
                    dividerIds: [],
                    promptDefaultStates: {},
                    regexIds: [],
                    regexDefaultDisabled: {},
                    _oldDefaultStates: pl.promptDefaultStates || {},
                    _oldRegexDisabled: pl.regexDefaultDisabled || {},
                };
                (pl.promptIds || []).forEach(pid => oldPromptOwner.set(pid, b));
                (pl.regexIds || []).forEach(rid => oldRegexOwner.set(rid, b));
                return b;
            });
            return { buckets, oldPromptOwner, oldRegexOwner };
        }
        const single = {
            id: src.id || generateUuid(),
            label: src.label,
            isSkeleton: isFirstSkeleton,
            enabled: true,
            promptIds: [],
            dividerIds: [],
            promptDefaultStates: {},
            regexIds: [],
            regexDefaultDisabled: {},
            _oldDefaultStates: {},
            _oldRegexDisabled: {},
        };
        return { buckets: [single], oldPromptOwner: null, oldRegexOwner: null };
    };

    // Collect trailing assistant prefill items across all sources: [{ ref, sourceIndex, ownerBucket, promptId }]
    const trailingPrefillEntries = [];

    // --- 1. Process Layer 0 (Skeleton Base) ---
    const basePromptById = new Map(skeletonSource.preset.prompts.map(p => [p.identifier, deepClone(p)]));
    const baseOrder = extractActiveOrder(skeletonSource.preset);
    const baseTrailingPrefillIds = opts.alignByChatHistory
        ? detectTrailingAssistantPrefillIds(baseOrder, basePromptById)
        : new Set();
    const baseBucketInfo = initSourceLayerBuckets(skeletonSource, true);
    sourceSubLayers.set(0, baseBucketInfo);

    const skeletonPreOrder = [];
    const skeletonPostOrder = [];
    let seenBaseChatHistory = false;

    for (const ord of baseOrder) {
        const origPrompt = basePromptById.get(ord.identifier);
        if (!origPrompt) continue;

        const origId = origPrompt.identifier;
        const isPureMarker = PURE_MARKERS.has(origId) || origPrompt.marker === true;
        const isContentSystem = CONTENT_SYSTEM_IDS.has(origId);

        if (!ord.enabled && !opts.includeDisabledPrompts && !isPureMarker && !isContentSystem) {
            continue;
        }

        let targetId = origId;
        if (isPureMarker || isContentSystem) {
            reserveId(targetId, false);
        } else {
            const res = reserveId(targetId, true);
            targetId = res.id;
            origPrompt.identifier = targetId;
        }

        let ownerBucket = baseBucketInfo.buckets[0];
        if (!isPureMarker) {
            registerAndStabilizeDepthOrder(origPrompt, false);
            const sig = normalizeTextSignature(origPrompt.role, origPrompt.content);
            if (sig) seenContentSignatures.add(sig);

            const hasCustomSystemContent = isContentSystem
                && Boolean(String(origPrompt.content || '').trim())
                && !STOCK_BOILERPLATES.has(String(origPrompt.content || '').trim());

            if (!isContentSystem || hasCustomSystemContent) {
                if (!isContentSystem) stats.totalCustomPrompts += 1;
                ownerBucket = baseBucketInfo.oldPromptOwner?.get(origId) || baseBucketInfo.buckets[0];
                ownerBucket.promptIds.push(targetId);
                const remembered = ownerBucket._oldDefaultStates?.[origId];
                ownerBucket.promptDefaultStates[targetId] = remembered !== undefined ? Boolean(remembered) : Boolean(ord.enabled);
            }
        }

        finalPromptsMap.set(targetId, origPrompt);

        const orderRef = { identifier: targetId, enabled: Boolean(ord.enabled) };
        if (targetId === 'chatHistory') {
            seenBaseChatHistory = true;
            skeletonPostOrder.push(orderRef);
        } else if (!seenBaseChatHistory) {
            skeletonPreOrder.push(orderRef);
        } else if (baseTrailingPrefillIds.has(origId)) {
            // Peel trailing assistant prefill into final tail zone so overlay system/user instructions stay BEFORE it!
            trailingPrefillEntries.push({
                ref: orderRef,
                sourceIndex: 0,
                ownerBucket,
                promptId: targetId,
            });
        } else {
            skeletonPostOrder.push(orderRef);
        }
    }

    if (!seenBaseChatHistory) {
        reserveId('chatHistory', false);
        if (!finalPromptsMap.has('chatHistory')) {
            finalPromptsMap.set('chatHistory', {
                identifier: 'chatHistory',
                name: 'Chat History',
                system_prompt: true,
                marker: true,
            });
        }
        const jbIdx = skeletonPreOrder.findIndex(x => x.identifier === 'jailbreak');
        if (jbIdx !== -1) {
            const trailing = skeletonPreOrder.splice(jbIdx);
            skeletonPostOrder.push({ identifier: 'chatHistory', enabled: true }, ...trailing);
        } else {
            skeletonPostOrder.push({ identifier: 'chatHistory', enabled: true });
        }
    }

    layersMeta.push(...baseBucketInfo.buckets);

    // --- 2. Process Overlay Layers (Layer 1..N-1) with 5-Zone Nearest-Anchor Topology ---
    const overlayTopPreambleBlocks = [];
    const overlayPreHistoryBlocks = [];
    const overlayPostBlocks = [];

    for (let i = 1; i < normalizedSources.length; i++) {
        const src = normalizedSources[i];
        const pMap = new Map(src.preset.prompts.map(p => [p.identifier, deepClone(p)]));
        const ordList = extractActiveOrder(src.preset);
        const trailingTailSet = opts.alignByChatHistory
            ? detectTrailingAssistantPrefillIds(ordList, pMap)
            : new Set();

        const bucketInfo = initSourceLayerBuckets(src, false);
        sourceSubLayers.set(i, bucketInfo);

        const hasChatHistory = ordList.some(o => o.identifier === 'chatHistory');
        const hasEarlyCharLoreMarker = ordList.some(o => EARLY_CHAR_LORE_MARKERS.has(o.identifier));
        let passedEarlyCharLore = false;
        let passedChatHistory = false;

        const layerTopPreamble = [];
        const layerPre = [];
        const layerPost = [];

        for (const ord of ordList) {
            if (EARLY_CHAR_LORE_MARKERS.has(ord.identifier)) {
                passedEarlyCharLore = true;
            }
            if (ord.identifier === 'chatHistory') {
                passedChatHistory = true;
                stats.dedupedMarkers += 1;
                continue;
            }

            const prompt = pMap.get(ord.identifier);
            if (!prompt) continue;

            const origId = prompt.identifier;
            const isPureMarker = PURE_MARKERS.has(origId) || prompt.marker === true;
            if (isPureMarker) {
                stats.dedupedMarkers += 1;
                continue;
            }

            if (!ord.enabled && !opts.includeDisabledPrompts) {
                continue;
            }

            const isContentSystem = CONTENT_SYSTEM_IDS.has(origId);
            const trimmedContent = String(prompt.content || '').trim();

            if (isContentSystem) {
                if (!trimmedContent || STOCK_BOILERPLATES.has(trimmedContent)) {
                    stats.skippedEmptySystemSlots += 1;
                    continue;
                }
                if (!ord.enabled && !opts.includeDisabledPrompts) {
                    continue;
                }
            }

            const sig = normalizeTextSignature(prompt.role, prompt.content);
            if (opts.dedupIdenticalContent && sig && seenContentSignatures.has(sig)) {
                stats.dedupedContents += 1;
                continue;
            }
            if (sig) {
                seenContentSignatures.add(sig);
            }

            let newId = origId;
            if (isContentSystem) {
                newId = reserveId(generateUuid(), true).id;
                stats.convertedSystemSlots += 1;
                prompt.system_prompt = false;
                prompt.marker = false;
            } else {
                newId = reserveId(origId, true).id;
                prompt.system_prompt = false;
                prompt.marker = false;
            }
            prompt.identifier = newId;

            const ownerBucket = bucketInfo.oldPromptOwner?.get(origId) || bucketInfo.buckets[0];
            registerAndStabilizeDepthOrder(prompt, true);
            prompt.name = formatPrefixedName(prompt.name || ord.identifier, ownerBucket.label, opts.prefixPromptNames);

            finalPromptsMap.set(newId, prompt);
            stats.totalCustomPrompts += 1;

            const isEnabled = Boolean(ord.enabled);
            ownerBucket.promptIds.push(newId);
            const remembered = ownerBucket._oldDefaultStates?.[origId];
            ownerBucket.promptDefaultStates[newId] = remembered !== undefined ? Boolean(remembered) : isEnabled;

            const ref = { identifier: newId, enabled: isEnabled };
            if (opts.alignByChatHistory && trailingTailSet.has(origId)) {
                trailingPrefillEntries.push({
                    ref,
                    sourceIndex: i,
                    ownerBucket,
                    promptId: newId,
                });
            } else if (opts.alignByChatHistory && hasChatHistory && passedChatHistory) {
                layerPost.push(ref);
            } else if (!opts.alignByChatHistory) {
                layerPost.push(ref);
            } else if (hasEarlyCharLoreMarker && !passedEarlyCharLore && Number(prompt.injection_position) !== 1) {
                layerTopPreamble.push(ref);
            } else {
                layerPre.push(ref);
            }
        }

        const primaryOverlayBucket = bucketInfo.buckets[0];
        if (opts.insertLayerDividers && layerTopPreamble.length > 0) {
            const divId = reserveId(`${DIVIDER_ID_PREFIX}top-${i}-${generateUuid().slice(0, 8)}`, false).id;
            finalPromptsMap.set(divId, {
                identifier: divId,
                name: `━━ 📁 [${src.label} · 顶层导言] ━━`,
                role: 'system',
                content: '',
                system_prompt: false,
                marker: false,
                enabled: false,
                injection_position: 0,
                injection_depth: 4,
            });
            primaryOverlayBucket.dividerIds.push(divId);
            layerTopPreamble.unshift({ identifier: divId, enabled: false });
        }

        if (opts.insertLayerDividers && layerPre.length > 0) {
            const divId = reserveId(`${DIVIDER_ID_PREFIX}pre-${i}-${generateUuid().slice(0, 8)}`, false).id;
            finalPromptsMap.set(divId, {
                identifier: divId,
                name: `━━ 📁 [${src.label} · 前置设定] ━━`,
                role: 'system',
                content: '',
                system_prompt: false,
                marker: false,
                enabled: false,
                injection_position: 0,
                injection_depth: 4,
            });
            primaryOverlayBucket.dividerIds.push(divId);
            layerPre.unshift({ identifier: divId, enabled: false });
        }

        if (opts.insertLayerDividers && layerPost.length > 0) {
            const divId = reserveId(`${DIVIDER_ID_PREFIX}post-${i}-${generateUuid().slice(0, 8)}`, false).id;
            finalPromptsMap.set(divId, {
                identifier: divId,
                name: `━━ 📁 [${src.label}${opts.alignByChatHistory ? ' · 后置指令' : ''}] ━━`,
                role: 'system',
                content: '',
                system_prompt: false,
                marker: false,
                enabled: false,
                injection_position: 0,
                injection_depth: 4,
            });
            primaryOverlayBucket.dividerIds.push(divId);
            layerPost.unshift({ identifier: divId, enabled: false });
        }

        if (layerTopPreamble.length > 0) overlayTopPreambleBlocks.push(...layerTopPreamble);
        if (layerPre.length > 0) overlayPreHistoryBlocks.push(...layerPre);
        if (layerPost.length > 0) overlayPostBlocks.push(...layerPost);
        layersMeta.push(...bucketInfo.buckets);
    }

    // --- 2.5 Arbitrate Competing Trailing Assistant Prefills (Prevent Dual <think> / Dual Prefill Clash) ---
    const enabledTrailingPrefills = trailingPrefillEntries.filter(e => e.ref.enabled);
    if (opts.arbitrateAssistantPrefill && enabledTrailingPrefills.length > 1) {
        // Prefer the parameter-base preset's trailing prefill if it has one; otherwise keep the first enabled one
        let winner = enabledTrailingPrefills.find(e => e.sourceIndex === paramBaseIndex) || enabledTrailingPrefills[0];
        for (const entry of enabledTrailingPrefills) {
            if (entry !== winner) {
                entry.ref.enabled = false;
                entry.ownerBucket.promptDefaultStates[entry.promptId] = false;
                stats.arbitratedPrefills += 1;
            }
        }
        diagnostics.push(`检测到 ${enabledTrailingPrefills.length} 个预设同时含有尾置 Assistant 预填充/思维链引导，已自动保留「${winner.ownerBucket.label}」并静默其余 ${stats.arbitratedPrefills} 条，防止双 <think> 冲突`);
    }

    // --- 3. Assemble 5-Zone Final Order ---
    // Insert overlayTopPreambleBlocks right before the first early char/worldInfo marker in skeletonPreOrder
    const combinedPre = [...skeletonPreOrder];
    if (overlayTopPreambleBlocks.length > 0) {
        const firstEarlyIdx = combinedPre.findIndex(x => EARLY_CHAR_LORE_MARKERS.has(x.identifier));
        if (firstEarlyIdx !== -1) {
            combinedPre.splice(firstEarlyIdx, 0, ...overlayTopPreambleBlocks);
        } else {
            // Insert right after 'main' if present, else at start
            const mainIdx = combinedPre.findIndex(x => x.identifier === 'main');
            if (mainIdx !== -1) combinedPre.splice(mainIdx + 1, 0, ...overlayTopPreambleBlocks);
            else combinedPre.unshift(...overlayTopPreambleBlocks);
        }
    }

    // Insert overlayPreHistoryBlocks right before agentTask / chatHistory
    if (overlayPreHistoryBlocks.length > 0) {
        if (combinedPre.length > 0 && combinedPre[combinedPre.length - 1].identifier === 'agentTask') {
            const agentTaskRef = combinedPre.pop();
            combinedPre.push(...overlayPreHistoryBlocks, agentTaskRef);
        } else {
            combinedPre.push(...overlayPreHistoryBlocks);
        }
    }

    // Assemble Post-History: skeletonPostOrder -> overlayPostBlocks -> trailingPrefillEntries -> agentResults
    const combinedPost = [...skeletonPostOrder];
    let agentResultsRef = null;
    if (combinedPost.length > 0 && combinedPost[combinedPost.length - 1].identifier === 'agentResults') {
        agentResultsRef = combinedPost.pop();
    }
    if (overlayPostBlocks.length > 0) {
        combinedPost.push(...overlayPostBlocks);
    }
    if (trailingPrefillEntries.length > 0) {
        combinedPost.push(...trailingPrefillEntries.map(e => e.ref));
    }
    if (agentResultsRef) {
        combinedPost.push(agentResultsRef);
    }

    let finalOrder = [...combinedPre, ...combinedPost];
    const orderIdSet = new Set(finalOrder.map(x => x.identifier));

    for (const defPrompt of DEFAULT_SYSTEM_PROMPTS) {
        if (!finalPromptsMap.has(defPrompt.identifier)) {
            finalPromptsMap.set(defPrompt.identifier, deepClone(defPrompt));
        }
        if (AGENT_MARKER_SPECS[defPrompt.identifier]) {
            finalPromptsMap.set(
                defPrompt.identifier,
                canonicalizeAgentMarker(finalPromptsMap.get(defPrompt.identifier), defPrompt.identifier),
            );
            if (!orderIdSet.has(defPrompt.identifier)) {
                if (defPrompt.identifier === 'agentSystemPrompt') {
                    const mainIdx = finalOrder.findIndex(x => x.identifier === 'main');
                    if (mainIdx !== -1) finalOrder.splice(mainIdx, 0, { identifier: 'agentSystemPrompt', enabled: true });
                    else finalOrder.unshift({ identifier: 'agentSystemPrompt', enabled: true });
                } else if (defPrompt.identifier === 'agentTask') {
                    const chIdx = finalOrder.findIndex(x => x.identifier === 'chatHistory');
                    if (chIdx !== -1) finalOrder.splice(chIdx, 0, { identifier: 'agentTask', enabled: true });
                    else finalOrder.push({ identifier: 'agentTask', enabled: true });
                } else if (defPrompt.identifier === 'agentResults') {
                    finalOrder.push({ identifier: 'agentResults', enabled: true });
                }
                orderIdSet.add(defPrompt.identifier);
            }
        }
    }

    const verifiedOrder = [];
    const verifiedSeen = new Set();
    for (const item of finalOrder) {
        if (!item || !item.identifier || verifiedSeen.has(item.identifier)) continue;
        const pObj = finalPromptsMap.get(item.identifier);
        if (!pObj) continue;
        verifiedSeen.add(item.identifier);
        const en = Boolean(item.enabled);
        verifiedOrder.push({ identifier: item.identifier, enabled: en });
        if (en && !PURE_MARKERS.has(pObj.identifier) && pObj.marker !== true) {
            stats.estimatedActiveTokens += estimateTokenCountRough(pObj.content);
        }
    }

    merged.prompts = Array.from(finalPromptsMap.values());
    merged.prompt_order = [
        { character_id: 100000, order: deepClone(verifiedOrder) },
        { character_id: 100001, order: deepClone(verifiedOrder) },
    ];

    // --- 4. Merge Extensions (Regex Scripts + Tavern Helper + TauriTavern Embedded Assets) ---
    if (!isPlainObject(merged.extensions)) {
        merged.extensions = {};
    }

    if (opts.mergeRegexScripts) {
        const mergedRegexes = [];
        const usedRegexIds = new Set();
        const seenRegexSigs = new Set();

        normalizedSources.forEach((src, idx) => {
            const rxList = extractRegexList(src.preset);
            const bucketInfo = sourceSubLayers.get(idx);

            for (const rx of rxList) {
                const origRxId = rx.id;
                const sig = JSON.stringify([
                    String(rx.findRegex || ''),
                    String(rx.replaceString || ''),
                    rx.placement ?? null,
                    Boolean(rx.promptOnly),
                    Boolean(rx.markdownOnly),
                ]);

                if (rx.findRegex && seenRegexSigs.has(sig)) {
                    stats.dedupedRegexCount += 1;
                    continue;
                }
                if (rx.findRegex) seenRegexSigs.add(sig);

                let rxId = typeof origRxId === 'string' && origRxId.trim() ? origRxId.trim() : generateUuid();
                if (usedRegexIds.has(rxId)) {
                    rxId = generateUuid();
                    while (usedRegexIds.has(rxId)) rxId = generateUuid();
                }
                usedRegexIds.add(rxId);
                rx.id = rxId;

                const ownerBucket = bucketInfo.oldRegexOwner?.get(origRxId) || bucketInfo.buckets[0];
                rx.scriptName = formatPrefixedName(rx.scriptName || '正则规则', ownerBucket.label, opts.prefixPromptNames && idx > 0);

                const isDisabled = Boolean(rx.disabled);
                ownerBucket.regexIds.push(rxId);
                const rememberedDis = ownerBucket._oldRegexDisabled?.[origRxId];
                ownerBucket.regexDefaultDisabled[rxId] = rememberedDis !== undefined ? Boolean(rememberedDis) : isDisabled;

                mergedRegexes.push(rx);
                stats.mergedRegexCount += 1;
            }
        });

        if (mergedRegexes.length > 0 || Array.isArray(merged.extensions.regex_scripts)) {
            merged.extensions.regex_scripts = mergedRegexes;
        }
        delete merged.extensions.RegexBinding;
    }

    if (opts.mergeTavernHelper) {
        const mergedHelperScripts = [];
        const usedScriptIds = new Set();
        const mergedHelperVars = {};
        let foundAnyHelper = false;
        let helperBaseShapeIsArray = false;

        normalizedSources.forEach((src, idx) => {
            const th = src.preset?.extensions?.tavern_helper;
            if (!th) return;
            foundAnyHelper = true;

            let scripts = [];
            if (Array.isArray(th)) {
                if (idx === 0) helperBaseShapeIsArray = true;
                scripts = th;
            } else if (isPlainObject(th)) {
                if (Array.isArray(th.scripts)) scripts = th.scripts;
                else if (isPlainObject(th.script) && Array.isArray(th.script.scripts)) scripts = th.script.scripts;
                if (isPlainObject(th.variables)) {
                    for (const [vk, vv] of Object.entries(th.variables)) {
                        if (mergedHelperVars[vk] === undefined || idx === 0) {
                            mergedHelperVars[vk] = deepClone(vv);
                        }
                    }
                }
            }

            for (const sc of scripts) {
                if (!isPlainObject(sc)) continue;
                const copy = deepClone(sc);
                let scId = typeof copy.id === 'string' && copy.id ? copy.id : generateUuid();
                if (usedScriptIds.has(scId)) {
                    scId = generateUuid();
                }
                usedScriptIds.add(scId);
                copy.id = scId;
                if (copy.name) {
                    copy.name = formatPrefixedName(copy.name, src.label, opts.prefixPromptNames && idx > 0);
                }
                mergedHelperScripts.push(copy);
                stats.mergedHelperScripts += 1;
            }
        });

        if (foundAnyHelper) {
            if (helperBaseShapeIsArray && Object.keys(mergedHelperVars).length === 0) {
                merged.extensions.tavern_helper = mergedHelperScripts;
            } else {
                const baseTh = isPlainObject(merged.extensions.tavern_helper) ? merged.extensions.tavern_helper : {};
                merged.extensions.tavern_helper = {
                    ...baseTh,
                    scripts: mergedHelperScripts,
                    ...(Object.keys(mergedHelperVars).length > 0 ? { variables: mergedHelperVars } : {}),
                };
            }
        }
    }

    for (let i = 1; i < normalizedSources.length; i++) {
        const ext = normalizedSources[i].preset?.extensions;
        if (!isPlainObject(ext)) continue;
        for (const [k, v] of Object.entries(ext)) {
            if (k === 'regex_scripts' || k === 'RegexBinding' || k === 'tavern_helper' || k === EXTENSION_KEY) continue;
            if (merged.extensions[k] === undefined) {
                merged.extensions[k] = deepClone(v);
            } else if (k === 'tauritavern' && isPlainObject(merged.extensions.tauritavern) && isPlainObject(v)) {
                for (const [tk, tv] of Object.entries(v)) {
                    if (merged.extensions.tauritavern[tk] === undefined) {
                        merged.extensions.tauritavern[tk] = deepClone(tv);
                    }
                }
            }
        }
    }

    const cleanLayers = layersMeta.map((b) => {
        const copy = { ...b };
        delete copy._oldDefaultStates;
        delete copy._oldRegexDisabled;
        return copy;
    });

    merged.extensions[EXTENSION_KEY] = {
        version: 4,
        createdAt: new Date().toISOString(),
        paramBaseLabel: paramBaseSource.label,
        layers: cleanLayers,
    };

    return { preset: merged, stats, diagnostics };
}

// ============================================================================
// Non-Destructive Layer Lifecycle Operations (Toggle, Sub-Item Edit, Reset, Clean Uninstall)
// ============================================================================

function setMergedLayerEnabled(presetData, layerId, enableLayer) {
    const meta = presetData?.extensions?.[EXTENSION_KEY];
    if (!meta || !Array.isArray(meta.layers)) {
        throw new Error('当前预设不包含多预设图层元数据');
    }
    const layer = meta.layers.find(l => l.id === layerId);
    if (!layer) {
        throw new Error('未找到指定的子预设图层');
    }

    layer.enabled = Boolean(enableLayer);
    const idSet = new Set(layer.promptIds || []);
    const divSet = new Set(layer.dividerIds || []);

    if (Array.isArray(presetData.prompt_order)) {
        for (const slot of presetData.prompt_order) {
            if (!isPlainObject(slot) || !Array.isArray(slot.order)) continue;
            for (const entry of slot.order) {
                if (!entry) continue;
                if (divSet.has(entry.identifier)) {
                    entry.enabled = false;
                    continue;
                }
                if (!idSet.has(entry.identifier)) continue;
                if (!enableLayer) {
                    entry.enabled = false;
                } else {
                    const orig = layer.promptDefaultStates?.[entry.identifier];
                    entry.enabled = orig !== undefined ? Boolean(orig) : true;
                }
            }
        }
    }

    const rxIdSet = new Set(layer.regexIds || []);
    if (rxIdSet.size > 0 && Array.isArray(presetData?.extensions?.regex_scripts)) {
        for (const rx of presetData.extensions.regex_scripts) {
            if (!rx || !rxIdSet.has(rx.id)) continue;
            if (!enableLayer) {
                rx.disabled = true;
            } else {
                const origDis = layer.regexDefaultDisabled?.[rx.id];
                rx.disabled = origDis !== undefined ? Boolean(origDis) : false;
            }
        }
    }

    return presetData;
}

function setSingleLayerPromptEnabled(presetData, layerId, promptId, enabled) {
    const meta = presetData?.extensions?.[EXTENSION_KEY];
    const layer = meta?.layers?.find(l => l.id === layerId);
    if (layer && layer.promptDefaultStates) {
        layer.promptDefaultStates[promptId] = Boolean(enabled);
    }
    if (Array.isArray(presetData?.prompt_order)) {
        for (const slot of presetData.prompt_order) {
            if (!isPlainObject(slot) || !Array.isArray(slot.order)) continue;
            const target = slot.order.find(e => e && e.identifier === promptId);
            if (target) target.enabled = Boolean(enabled);
        }
    }
    return presetData;
}

function setSingleLayerRegexDisabled(presetData, layerId, regexId, disabled) {
    const meta = presetData?.extensions?.[EXTENSION_KEY];
    const layer = meta?.layers?.find(l => l.id === layerId);
    if (layer && layer.regexDefaultDisabled) {
        layer.regexDefaultDisabled[regexId] = Boolean(disabled);
    }
    if (Array.isArray(presetData?.extensions?.regex_scripts)) {
        const target = presetData.extensions.regex_scripts.find(r => r && r.id === regexId);
        if (target) target.disabled = Boolean(disabled);
    }
    return presetData;
}

/**
 * Cleanly uninstalls a single sub-preset layer from an active merged preset,
 * purging all its custom prompts, dividers, prompt_order references, and regexes without orphan dangling refs.
 */
function removeLayerFromMergedPreset(presetData, layerId) {
    const meta = presetData?.extensions?.[EXTENSION_KEY];
    if (!meta || !Array.isArray(meta.layers)) {
        throw new Error('当前预设不包含多预设图层元数据');
    }
    if (meta.layers.length <= 1) {
        throw new Error('至少需要保留 1 个预设图层，无法卸载最后一个图层');
    }

    const idx = meta.layers.findIndex(l => l.id === layerId);
    if (idx === -1) {
        throw new Error('未找到要卸载的图层');
    }

    const removedLayer = meta.layers[idx];
    const removeCustomPromptIds = new Set();
    const clearBuiltinSystemIds = new Set();

    for (const pid of [...(removedLayer.promptIds || []), ...(removedLayer.dividerIds || [])]) {
        if (PURE_MARKERS.has(pid)) continue;
        if (CONTENT_SYSTEM_IDS.has(pid)) {
            // Mandatory built-in slot ('main', 'nsfw', 'jailbreak', 'enhanceDefinitions'): clear content & disable instead of deleting definition
            clearBuiltinSystemIds.add(pid);
        } else {
            removeCustomPromptIds.add(pid);
        }
    }

    if (Array.isArray(presetData.prompts)) {
        presetData.prompts = presetData.prompts.filter(p => p && !removeCustomPromptIds.has(p.identifier));
        for (const p of presetData.prompts) {
            if (clearBuiltinSystemIds.has(p.identifier)) {
                p.content = '';
            }
        }
    }

    if (Array.isArray(presetData.prompt_order)) {
        for (const slot of presetData.prompt_order) {
            if (!isPlainObject(slot) || !Array.isArray(slot.order)) continue;
            slot.order = slot.order.filter(e => e && !removeCustomPromptIds.has(e.identifier));
            for (const e of slot.order) {
                if (clearBuiltinSystemIds.has(e.identifier)) {
                    e.enabled = false;
                }
            }
        }
    }

    const removeRxIds = new Set(removedLayer.regexIds || []);
    if (removeRxIds.size > 0 && Array.isArray(presetData?.extensions?.regex_scripts)) {
        presetData.extensions.regex_scripts = presetData.extensions.regex_scripts.filter(r => r && !removeRxIds.has(r.id));
    }

    meta.layers.splice(idx, 1);
    if (!meta.layers.some(l => l.isSkeleton) && meta.layers.length > 0) {
        meta.layers[0].isSkeleton = true;
    }

    return presetData;
}

// ============================================================================
// Persistent Recipes Storage (`extensionSettings` + `localStorage` fallback)
// ============================================================================

function loadSavedRecipes() {
    try {
        const ctx = typeof window !== 'undefined' ? window.SillyTavern?.getContext?.() : null;
        const extRecipes = ctx?.extensionSettings?.[EXTENSION_KEY]?.recipes;
        if (Array.isArray(extRecipes)) return extRecipes;
    } catch {}
    try {
        const raw = localStorage.getItem(LOCAL_RECIPE_STORAGE_KEY);
        if (raw) {
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed)) return parsed;
        }
    } catch {}
    return [];
}

function persistSavedRecipes(recipes) {
    try {
        const ctx = typeof window !== 'undefined' ? window.SillyTavern?.getContext?.() : null;
        if (ctx?.extensionSettings) {
            if (!isPlainObject(ctx.extensionSettings[EXTENSION_KEY])) {
                ctx.extensionSettings[EXTENSION_KEY] = {};
            }
            ctx.extensionSettings[EXTENSION_KEY].recipes = recipes;
            ctx.saveSettingsDebounced?.();
        }
    } catch {}
    try {
        localStorage.setItem(LOCAL_RECIPE_STORAGE_KEY, JSON.stringify(recipes));
    } catch {}
}

// ============================================================================
// Browser / TauriTavern Runtime UI Integration
// ============================================================================

const uiState = {
    activeTab: 'merge', // 'merge' | 'preview' | 'layers'
    showPasteBox: false,
    showAdvancedStrategy: false,
    chipSearchQuery: '',
    previewSearchQuery: '',
    previewFilterMode: 'all', // 'all' | 'enabled' | 'depth' | 'prefill'
    peekPromptIds: new Set(),
    expandedLayerIds: new Set(),
    notice: null,
    queue: [],
    mergedName: '',
    nameManuallyEdited: false,
    options: {
        alignByChatHistory: true,
        arbitrateAssistantPrefill: true,
        stabilizeDepthOrder: true,
        stripSensitiveFields: true,
        dedupIdenticalContent: true,
        prefixPromptNames: true,
        insertLayerDividers: true,
        includeDisabledPrompts: true,
        mergeRegexScripts: true,
        mergeTavernHelper: true,
    },
};

let noticeTimer = null;

function setModalNotice(type, text, autoClearMs = 4800) {
    uiState.notice = { type, text };
    if (noticeTimer) clearTimeout(noticeTimer);
    if (autoClearMs > 0) {
        noticeTimer = setTimeout(() => {
            uiState.notice = null;
            const bar = modalBackdropEl?.querySelector('.mpm-notice-bar');
            if (bar) bar.remove();
        }, autoClearMs);
    }
}

function getSTContext() {
    return window.SillyTavern?.getContext?.() || null;
}

function getOpenAIPresetManager() {
    const ctx = getSTContext();
    return ctx?.getPresetManager?.('openai') || ctx?.getPresetManager?.() || null;
}

function getInstalledPresetNames() {
    const pm = getOpenAIPresetManager();
    if (!pm) return [];
    const { preset_names } = pm.getPresetList('openai');
    if (Array.isArray(preset_names)) {
        return preset_names.filter(Boolean);
    }
    if (isPlainObject(preset_names)) {
        return Object.keys(preset_names).filter(Boolean);
    }
    return [];
}

function getActiveMergedMetadata() {
    const pm = getOpenAIPresetManager();
    if (!pm) return null;
    const currentName = pm.getSelectedPresetName?.();
    if (!currentName) return null;
    const presetObj = pm.getCompletionPresetByName?.(currentName);
    const meta = presetObj?.extensions?.[EXTENSION_KEY];
    if (meta && Array.isArray(meta.layers) && meta.layers.length > 0) {
        return { presetName: currentName, presetObj, meta };
    }
    return null;
}

function notifyBoth(type, msg, title = '多预设叠加器') {
    setModalNotice(type, msg);
    if (typeof window.toastr?.[type] === 'function') {
        window.toastr[type](msg, title);
    } else {
        console.log(`[MultiPresetMerger][${type}] ${title}: ${msg}`);
    }
}

function escapeHtmlSafe(str) {
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function summarizePresetCounts(raw) {
    try {
        const norm = normalizeInputPreset(raw, 'tmp');
        const ord = extractActiveOrder(norm);
        let customCount = 0;
        let estTokens = 0;
        for (const o of ord) {
            const p = norm.prompts.find(x => x.identifier === o.identifier);
            if (!p) continue;
            const isPure = PURE_MARKERS.has(p.identifier) || p.marker === true;
            if (!isPure && !CONTENT_SYSTEM_IDS.has(p.identifier)) {
                customCount += 1;
            }
            if (o.enabled && !isPure) {
                estTokens += estimateTokenCountRough(p.content);
            }
        }
        const rxCount = extractRegexList(norm).length;
        const subLayerCount = norm?.extensions?.[EXTENSION_KEY]?.layers?.length || 0;
        return { customCount, rxCount, subLayerCount, estTokens, valid: true };
    } catch (err) {
        return { customCount: 0, rxCount: 0, subLayerCount: 0, estTokens: 0, valid: false, error: err.message };
    }
}

function syncAutoMergedName() {
    if (uiState.nameManuallyEdited) return;
    const active = uiState.queue.filter(q => q.enabled !== false);
    if (active.length === 0) {
        uiState.mergedName = '';
        return;
    }
    const joined = active.map(x => x.label).join('+');
    uiState.mergedName = sanitizePresetNameLocal(`叠加_${joined.length > 34 ? joined.slice(0, 34) : joined}`);
}

async function ensureAiConfigPanelAttached() {
    if (document.getElementById('settings_preset_openai')) {
        return;
    }
    const toggleIcon =
        document.querySelector('#ai-config-button .drawer-icon') ||
        document.querySelector('#ai-config-button .drawer-toggle') ||
        document.getElementById('ai-config-button');
    if (toggleIcon instanceof HTMLElement) {
        toggleIcon.click();
        for (let i = 0; i < 12; i++) {
            await new Promise(r => setTimeout(r, 40));
            if (document.getElementById('settings_preset_openai')) break;
        }
    }
}

async function resolveBackendSanitizedName(rawName) {
    const fallback = sanitizePresetNameLocal(rawName);
    try {
        const utilsMod = await import('/scripts/utils.js');
        if (typeof utilsMod?.getSanitizedFilename === 'function') {
            const backendName = await utilsMod.getSanitizedFilename(fallback);
            if (typeof backendName === 'string' && backendName.trim()) {
                return backendName.trim();
            }
        }
    } catch {}
    return fallback;
}

async function allowPresetRegexesIfPossible(presetName) {
    try {
        const mod = await import('/scripts/extensions/regex/engine.js');
        if (typeof mod?.allowPresetScripts === 'function') {
            mod.allowPresetScripts('openai', presetName);
        }
    } catch {}
}

async function askConfirmDialog(title, message) {
    const ctx = getSTContext();
    if (ctx?.Popup?.show?.confirm) {
        return Boolean(await ctx.Popup.show.confirm(title, message));
    }
    return window.confirm(`${title}\n\n${message}`);
}

async function askInputDialog(title, subtext, defaultVal = '') {
    const ctx = getSTContext();
    if (ctx?.Popup?.show?.input) {
        return await ctx.Popup.show.input(title, subtext, defaultVal);
    }
    return window.prompt(`${title} (${subtext})`, defaultVal);
}

async function saveAndActivatePreset(rawName, presetData, { isNewMerge = false } = {}) {
    const pm = getOpenAIPresetManager();
    if (!pm) {
        throw new Error('未找到对话补全 PresetManager，请确认当前已进入酒馆界面');
    }

    await ensureAiConfigPanelAttached();
    const cleanName = await resolveBackendSanitizedName(rawName);
    presetData.name = cleanName;

    if (isNewMerge) {
        try {
            const ctx = getSTContext();
            if (ctx?.eventSource && ctx?.eventTypes?.OAI_PRESET_IMPORT_READY) {
                await ctx.eventSource.emit(ctx.eventTypes.OAI_PRESET_IMPORT_READY, {
                    data: presetData,
                    presetName: cleanName,
                });
            }
        } catch {}
    }

    if (Array.isArray(presetData?.extensions?.regex_scripts) && presetData.extensions.regex_scripts.length > 0) {
        await allowPresetRegexesIfPossible(cleanName);
    }

    await pm.savePreset(cleanName, presetData);

    try {
        const oaiMod = await import('/scripts/openai.js');
        if (typeof oaiMod?.getPresetApplicationPromise === 'function') {
            await oaiMod.getPresetApplicationPromise();
        }
    } catch {}

    if (isNewMerge) {
        try {
            const { maybePromptForPresetEmbeddedProfiles } = await import('/scripts/tauri/agent-profiles/embedded-import.js');
            await maybePromptForPresetEmbeddedProfiles({ apiId: 'openai', name: cleanName, preset: presetData });
            const { maybePromptForPresetEmbeddedSkills } = await import('/scripts/tauri/agent-skills/embedded-import.js');
            await maybePromptForPresetEmbeddedSkills({ apiId: 'openai', name: cleanName, preset: presetData });
        } catch {}
    }

    updateInlineStatusBadge();
    return pm.getSelectedPresetName?.() || cleanName;
}

async function exportPresetJsonNative(filename, obj) {
    const finalFilename = filename.endsWith('.json') ? filename : `${filename}.json`;
    const jsonStr = JSON.stringify(obj, null, 2);

    try {
        const utilsMod = await import('/scripts/utils.js');
        if (typeof utilsMod?.download === 'function') {
            const res = await utilsMod.download(jsonStr, finalFilename, 'application/json');
            if (res?.delivered) {
                setModalNotice('success', `已导出「${finalFilename}」`);
            }
            return;
        }
    } catch {}

    const blob = new Blob([jsonStr], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = finalFilename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    }, 400);
    notifyBoth('success', `已导出 "${finalFilename}"`);
}

// ============================================================================
// Modal Rendering & Event Handling
// ============================================================================

let modalBackdropEl = null;

function onGlobalKeyDown(e) {
    if (e.key === 'Escape' && modalBackdropEl) {
        e.stopPropagation();
        closeMergerModal();
    }
}

function closeMergerModal() {
    if (modalBackdropEl) {
        modalBackdropEl.remove();
        modalBackdropEl = null;
    }
    document.removeEventListener('keydown', onGlobalKeyDown, true);
}

function openMergerModal(initialTab = null) {
    if (initialTab) {
        uiState.activeTab = initialTab;
    } else if (uiState.queue.length === 0 && getActiveMergedMetadata()) {
        uiState.activeTab = 'layers';
    } else {
        uiState.activeTab = 'merge';
    }

    if (!modalBackdropEl) {
        modalBackdropEl = document.createElement('div');
        modalBackdropEl.className = 'mpm-backdrop';
        modalBackdropEl.addEventListener('click', (e) => {
            if (e.target === modalBackdropEl) closeMergerModal();
        });
        document.body.appendChild(modalBackdropEl);
        document.addEventListener('keydown', onGlobalKeyDown, true);
    }
    renderModalContents(false);
}

function renderModalContents(preserveScroll = true) {
    if (!modalBackdropEl) return;

    const prevBody = modalBackdropEl.querySelector('.mpm-body');
    const savedScrollTop = preserveScroll && prevBody ? prevBody.scrollTop : 0;

    const activeMerged = getActiveMergedMetadata();
    const installedNames = getInstalledPresetNames();
    const savedRecipes = loadSavedRecipes();
    const enabledQueue = uiState.queue.filter(q => q.enabled !== false);

    let mergedPreviewResult = null;
    let mergePreviewError = null;
    if (enabledQueue.length >= 1) {
        try {
            mergedPreviewResult = mergePresetsEngine(uiState.queue, {
                ...uiState.options,
                mergedName: uiState.mergedName || '预览预设',
            });
        } catch (err) {
            mergePreviewError = err.message;
        }
    }

    // --- Tab 1: Merge Studio ---
    let previewAuditHtml = '';
    if (mergedPreviewResult) {
        const { stats, diagnostics, preset } = mergedPreviewResult;
        const totalOutLayers = preset?.extensions?.[EXTENSION_KEY]?.layers?.length || stats.sourceCount;
        previewAuditHtml = `
            <div class="mpm-audit-box">
                <div class="mpm-audit-title">
                    <span>🛡️ 5区拓扑与语义预检通过（输出 ${totalOutLayers} 个独立图层 · 约 ~${stats.estimatedActiveTokens} Tokens）</span>
                    <button type="button" class="mpm-btn mpm-btn-sm" id="mpm-jump-preview-btn">🩺 查看时间线</button>
                </div>
                <div class="mpm-kpi-grid">
                    <div class="mpm-kpi-item"><span>有效提示词</span><b>${stats.totalCustomPrompts} 条</b></div>
                    <div class="mpm-kpi-item"><span>去重系统锚点</span><b>${stats.dedupedMarkers} 处</b></div>
                    <div class="mpm-kpi-item"><span>重写冲突ID</span><b>${stats.remappedIds} 个</b></div>
                    <div class="mpm-kpi-item"><span>转化副预设主槽</span><b>${stats.convertedSystemSlots} 个</b></div>
                    <div class="mpm-kpi-item"><span>过滤重复正文</span><b>${stats.dedupedContents} 条</b></div>
                    <div class="mpm-kpi-item"><span>合并附带正则</span><b>${stats.mergedRegexCount} 条</b></div>
                    ${stats.arbitratedPrefills ? `<div class="mpm-kpi-item"><span>仲裁尾置预填充</span><b>${stats.arbitratedPrefills} 条</b></div>` : ''}
                    ${stats.stabilizedDepthInjections ? `<div class="mpm-kpi-item"><span>@D 深度防撞</span><b>${stats.stabilizedDepthInjections} 处</b></div>` : ''}
                    ${stats.strippedSensitiveCount ? `<div class="mpm-kpi-item"><span>拦截反代覆盖</span><b>${stats.strippedSensitiveCount} 项</b></div>` : ''}
                </div>
                ${diagnostics.map(d => `<div class="mpm-diag-note">💡 ${escapeHtmlSafe(d)}</div>`).join('')}
            </div>
        `;
    } else if (mergePreviewError) {
        previewAuditHtml = `
            <div class="mpm-audit-box" style="background:var(--mpm-danger-soft);border-color:var(--mpm-danger);">
                <div class="mpm-audit-title" style="color:var(--mpm-danger-ink);">⚠️ 预检异常</div>
                <div>${escapeHtmlSafe(mergePreviewError)}</div>
            </div>
        `;
    }

    const queuedInstalledNames = new Set(uiState.queue.filter(q => q.sourceType === 'installed').map(q => q.label));
    const chipFilter = uiState.chipSearchQuery.trim().toLowerCase();
    const filteredChips = installedNames.filter(n => !chipFilter || n.toLowerCase().includes(chipFilter));

    const enabledStrategyCount = [
        uiState.options.stripSensitiveFields,
        uiState.options.alignByChatHistory,
        uiState.options.arbitrateAssistantPrefill,
        uiState.options.stabilizeDepthOrder,
        uiState.options.dedupIdenticalContent,
        uiState.options.prefixPromptNames,
        uiState.options.insertLayerDividers,
        uiState.options.includeDisabledPrompts,
        uiState.options.mergeRegexScripts,
    ].filter(Boolean).length;

    const cleanCandidateName = sanitizePresetNameLocal(uiState.mergedName || '');
    const willOverwriteExisting = Boolean(cleanCandidateName) && installedNames.includes(cleanCandidateName);

    const mergeTabHtml = `
        <div class="mpm-import-row">
            <button type="button" class="mpm-btn mpm-btn-accent" id="mpm-pick-files-btn" style="flex:2;min-width:175px;">
                📂 批量导入手机预设 (.json)
            </button>
            <button type="button" class="mpm-btn" id="mpm-toggle-paste-btn" style="flex:1;min-width:100px;">
                📋 粘贴文本
            </button>
            <input type="file" id="mpm-hidden-file-input" multiple accept=".json,application/json,text/plain,*/*" style="display:none;" />
        </div>

        ${uiState.showPasteBox ? `
            <div class="mpm-paste-panel">
                <input type="text" id="mpm-paste-name-input" class="mpm-input" placeholder="给粘贴的预设起个简称（可留空自动识别）" />
                <textarea id="mpm-paste-json-textarea" class="mpm-textarea" placeholder="在此粘贴完整的酒馆预设 JSON 内容..."></textarea>
                <div style="display:flex;gap:8px;justify-content:flex-end;">
                    <button type="button" class="mpm-btn mpm-btn-sm" id="mpm-cancel-paste-btn">收起</button>
                    <button type="button" class="mpm-btn mpm-btn-primary mpm-btn-sm" id="mpm-confirm-paste-btn">➕ 解析并加入队列</button>
                </div>
            </div>
        ` : ''}

        ${savedRecipes.length > 0 ? `
            <div class="mpm-chip-pool-box">
                <div class="mpm-section-label"><span>⭐ 我的常用组合配方（点击一键载入队列）</span></div>
                <div class="mpm-chip-pool">
                    ${savedRecipes.map((rcp, rIdx) => `
                        <div class="mpm-recipe-pill" data-load-recipe="${rIdx}" title="点击载入配方">
                            <span>⭐ ${escapeHtmlSafe(rcp.name)} (${rcp.items?.length || 0})</span>
                            <span data-del-recipe="${rIdx}" style="opacity:0.7;padding-left:4px;" title="删除配方">✕</span>
                        </div>
                    `).join('')}
                </div>
            </div>
        ` : ''}

        ${installedNames.length > 0 ? `
            <div class="mpm-chip-pool-box">
                <div class="mpm-section-label">
                    <span>🏛️ 点选酒馆内已有预设快速加入/移出（${installedNames.length}）</span>
                </div>
                ${installedNames.length > 8 ? `
                    <input type="text" id="mpm-chip-search-input" class="mpm-input" style="min-height:33px;padding:5px 10px;font-size:12px;" placeholder="🔍 搜索已有预设名称..." value="${escapeHtmlSafe(uiState.chipSearchQuery)}" />
                ` : ''}
                <div class="mpm-chip-pool">
                    ${filteredChips.map((name) => {
                        const inQ = queuedInstalledNames.has(name);
                        return `
                            <button type="button" class="mpm-preset-chip ${inQ ? 'in-queue' : ''}" data-chip-preset="${escapeHtmlSafe(name)}" title="${escapeHtmlSafe(name)}">
                                <b>${inQ ? '✓' : '+'}</b>
                                <span>${escapeHtmlSafe(name)}</span>
                            </button>
                        `;
                    }).join('')}
                </div>
            </div>
        ` : ''}

        <div class="mpm-section-label">
            <span>📑 叠加顺序队列（#1 定骨架锚点，👑 定温度/采样参数）</span>
            <div style="display:flex;gap:6px;">
                ${uiState.queue.length >= 2 ? `<button type="button" class="mpm-btn mpm-btn-sm" id="mpm-save-recipe-btn">⭐ 存为配方</button>` : ''}
                ${uiState.queue.length > 0 ? `<button type="button" class="mpm-btn mpm-btn-danger mpm-btn-sm" id="mpm-clear-queue-btn">清空</button>` : ''}
            </div>
        </div>

        <div class="mpm-queue-list">
            ${uiState.queue.length === 0 ? `
                <div class="mpm-empty">
                    点击上方 <b>「📂 批量导入手机预设」</b> 一次多选数个 <code>.json</code> 文件，或直接点选上方胶囊把酒馆已有预设加入叠加队列。<br/>
                    自动完成 5 区锚点对齐、冲突 UUID 重映射、尾置双 <code>&lt;think&gt;</code> 预填充仲裁与正则合并。
                </div>
            ` : uiState.queue.map((item, idx) => {
                const counts = summarizePresetCounts(item.rawData);
                const isParamBase = item.isParamBase || (!uiState.queue.some(x => x.isParamBase) && idx === 0);
                return `
                    <div class="mpm-card ${idx === 0 ? 'is-skeleton' : ''} ${item.enabled === false ? 'is-muted' : ''}" data-idx="${idx}">
                        <div class="mpm-card-row1">
                            <div class="mpm-card-name-group">
                                <input type="checkbox" class="mpm-item-toggle" data-idx="${idx}" ${item.enabled !== false ? 'checked' : ''} style="width:18px;height:18px;accent-color:var(--mpm-accent);flex-shrink:0;" />
                                <span class="mpm-index-badge">#${idx + 1}</span>
                                <span class="mpm-card-title" title="${escapeHtmlSafe(item.label)}">${escapeHtmlSafe(item.label)}</span>
                            </div>
                            <button type="button" class="mpm-icon-btn" data-action="remove" data-idx="${idx}" title="移出队列">✕</button>
                        </div>
                        <div class="mpm-card-row2">
                            <div class="mpm-card-meta">
                                ${idx === 0 ? '<span class="mpm-tag mpm-tag-primary">⚓ 骨架基准</span>' : '<span class="mpm-tag">叠加层</span>'}
                                ${isParamBase ? '<span class="mpm-tag mpm-tag-param">👑 参数基底</span>' : ''}
                                ${counts.subLayerCount > 1 ? `<span class="mpm-tag mpm-tag-ok">含 ${counts.subLayerCount} 子层</span>` : ''}
                                <span class="mpm-tag">条目 ${counts.customCount} · ~${counts.estTokens}T</span>
                                ${counts.rxCount > 0 ? `<span class="mpm-tag">正则 ${counts.rxCount}</span>` : ''}
                            </div>
                            <div class="mpm-card-actions">
                                <button type="button" class="mpm-icon-btn ${isParamBase ? 'is-active-param' : ''}" data-action="param" data-idx="${idx}" title="设为采样温度与预填充基底">👑</button>
                                <button type="button" class="mpm-icon-btn" data-action="rename" data-idx="${idx}" title="修改简称">✏️</button>
                                <button type="button" class="mpm-icon-btn" data-action="up" data-idx="${idx}" ${idx === 0 ? 'disabled' : ''} title="上移">↑</button>
                                <button type="button" class="mpm-icon-btn" data-action="down" data-idx="${idx}" ${idx === uiState.queue.length - 1 ? 'disabled' : ''} title="下移">↓</button>
                            </div>
                        </div>
                    </div>
                `;
            }).join('')}
        </div>

        ${previewAuditHtml}

        ${uiState.queue.length > 0 ? `
            <div class="mpm-section-label">
                <span>合并后预设保存名称</span>
                ${cleanCandidateName ? (
                    willOverwriteExisting
                        ? '<span class="mpm-tag mpm-tag-param">⚠️ 同名已存在（保存时提示确认覆盖）</span>'
                        : '<span class="mpm-tag mpm-tag-ok">✨ 将新建独立预设</span>'
                ) : ''}
            </div>
            <input type="text" id="mpm-merged-name-input" class="mpm-input" placeholder="输入合并后的新预设名称..." value="${escapeHtmlSafe(uiState.mergedName)}" />
        ` : ''}

        <div class="mpm-accordion">
            <button type="button" class="mpm-accordion-header" id="mpm-toggle-strategy-btn">
                <span>⚙️ 架构级防冲突与语义仲裁策略（已启用 ${enabledStrategyCount}/9 项）</span>
                <span>${uiState.showAdvancedStrategy ? '▲ 收起' : '▼ 展开设置'}</span>
            </button>
            ${uiState.showAdvancedStrategy ? `
                <div class="mpm-options-grid">
                    <label class="mpm-check-row">
                        <input type="checkbox" data-opt="stripSensitiveFields" ${uiState.options.stripSensitiveFields ? 'checked' : ''} />
                        <span><b>保护当前 API 反代与端点设置</b>：自动剥离外部预设文件中残留的 reverse_proxy / custom_url，防止公益站或反代断连</span>
                    </label>
                    <label class="mpm-check-row">
                        <input type="checkbox" data-opt="alignByChatHistory" ${uiState.options.alignByChatHistory ? 'checked' : ''} />
                        <span><b>5 区就近系统锚点拓扑归位</b>：自动识别顶层导言、角色世界书区、历史前衔接、历史后破限与尾置预填充区，严守原始语境层级</span>
                    </label>
                    <label class="mpm-check-row">
                        <input type="checkbox" data-opt="arbitrateAssistantPrefill" ${uiState.options.arbitrateAssistantPrefill ? 'checked' : ''} />
                        <span><b>尾置 Assistant 预填充与双 &lt;think&gt; 仲裁</b>：确保尾置 Assistant 引导词始终固定在最末尾不被状态栏指令顶开，并自动静默多余的第二条尾置预填充</span>
                    </label>
                    <label class="mpm-check-row">
                        <input type="checkbox" data-opt="stabilizeDepthOrder" ${uiState.options.stabilizeDepthOrder ? 'checked' : ''} />
                        <span><b>聊天深度注入 (@D) 同深度防撞</b>：多个预设向同一聊天深度注入同序号条目时自动顺延序号</span>
                    </label>
                    <label class="mpm-check-row">
                        <input type="checkbox" data-opt="dedupIdenticalContent" ${uiState.options.dedupIdenticalContent ? 'checked' : ''} />
                        <span><b>自动剔除完全重复的正文</b>：多个预设含相同防截断或 COT 段落时只留一份，省 Token 防复读</span>
                    </label>
                    <label class="mpm-check-row">
                        <input type="checkbox" data-opt="prefixPromptNames" ${uiState.options.prefixPromptNames ? 'checked' : ''} />
                        <span><b>添加 [图层名] 来源前缀</b>：清晰标注条目归属，多代二次合并时自动防套娃</span>
                    </label>
                    <label class="mpm-check-row">
                        <input type="checkbox" data-opt="insertLayerDividers" ${uiState.options.insertLayerDividers ? 'checked' : ''} />
                        <span><b>插入零 Token 视觉分隔条</b>：在原生 Prompt Manager 中插入默认关闭的分界标题</span>
                    </label>
                    <label class="mpm-check-row">
                        <input type="checkbox" data-opt="includeDisabledPrompts" ${uiState.options.includeDisabledPrompts ? 'checked' : ''} />
                        <span><b>保留未开启的备选子开关条目</b>：保持关闭状态并入，后续可在图层面板里随时点开</span>
                    </label>
                    <label class="mpm-check-row">
                        <input type="checkbox" data-opt="mergeRegexScripts" ${uiState.options.mergeRegexScripts ? 'checked' : ''} />
                        <span><b>无冲突合并预设正则与酒馆助手脚本</b>：自动重映射撞车 ID、去重相同规则并自动放行预设正则</span>
                    </label>
                </div>
            ` : ''}
        </div>
    `;

    // --- Tab 2: Diagnostics & 5-Zone Timeline Preview ---
    let previewTabHtml = '';
    const previewTargetPreset = mergedPreviewResult?.preset || activeMerged?.presetObj || null;
    if (!previewTargetPreset) {
        previewTabHtml = `
            <div class="mpm-empty">
                尚未在「➕ 组合工作台」添加待合并预设，且当前激活预设也不是合并预设。<br/>
                添加预设后即可在此检视 5 区拓扑发送顺序、<code>@D</code> 注入深度、语义诊断提示与每条正文内容。
            </div>
        `;
    } else {
        const pMap = new Map((previewTargetPreset.prompts || []).map(p => [p.identifier, p]));
        const ordList = extractActiveOrder(previewTargetPreset);
        const tailSet = detectTrailingAssistantPrefillIds(ordList, pMap);
        const q = uiState.previewSearchQuery.trim().toLowerCase();
        const mode = uiState.previewFilterMode;

        const roleBadge = (r) => {
            const rl = String(r || 'system').toLowerCase();
            if (rl === 'user') return 'USR';
            if (rl === 'assistant') return 'AST';
            return 'SYS';
        };

        let seenEarly = false;
        let seenChat = false;

        const rowsHtml = ordList.map((ord, idx) => {
            const p = pMap.get(ord.identifier);
            if (!p) return '';
            if (EARLY_CHAR_LORE_MARKERS.has(ord.identifier)) seenEarly = true;
            if (ord.identifier === 'chatHistory') {
                seenChat = true;
                if (mode === 'depth' || mode === 'prefill') return '';
                return `<div class="mpm-timeline-divider">💬 聊天历史锚点 (chatHistory) — 上方为前置设定，下方为后置指令与尾置预填充</div>`;
            }

            const isPure = PURE_MARKERS.has(p.identifier) || p.marker === true;
            const isDiv = isMergerDividerPrompt(p);
            const isDepth = Number(p.injection_position) === 1 && !isPure;
            const isTailPrefill = tailSet.has(p.identifier);

            if (mode === 'enabled' && !ord.enabled) return '';
            if (mode === 'depth' && !isDepth) return '';
            if (mode === 'prefill' && !isTailPrefill && String(p.role || '').toLowerCase() !== 'assistant') return '';

            const nameStr = String(p.name || p.identifier);
            const contentStr = String(p.content || '');
            if (q && !nameStr.toLowerCase().includes(q) && !contentStr.toLowerCase().includes(q)) {
                return '';
            }

            let zoneLabel = '';
            if (!isPure && !isDiv) {
                if (isDepth) zoneLabel = `@D ${p.injection_depth ?? 4} · 序${p.injection_order ?? 100}`;
                else if (isTailPrefill) zoneLabel = '尾置预填充';
                else if (seenChat) zoneLabel = '后置指令区';
                else if (!seenEarly) zoneLabel = '顶层导言区';
                else zoneLabel = '前置设定区';
            }

            const isPeeking = uiState.peekPromptIds.has(p.identifier);
            const tokEst = !isPure && contentStr.trim() ? estimateTokenCountRough(contentStr) : 0;

            return `
                <div class="mpm-timeline-item ${isPure ? 'is-marker' : ''} ${!ord.enabled ? 'is-off' : ''}">
                    <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
                        <div style="display:flex;align-items:center;gap:5px;min-width:0;flex:1;">
                            <span class="mpm-tag" style="font-weight:700;">#${idx + 1}</span>
                            ${isPure ? '<span class="mpm-tag mpm-tag-primary">系统锚点</span>' : `<span class="mpm-tag">${roleBadge(p.role)}</span>`}
                            ${zoneLabel ? `<span class="mpm-tag ${isDepth || isTailPrefill ? 'mpm-tag-param' : ''}">${escapeHtmlSafe(zoneLabel)}</span>` : ''}
                            <span style="font-size:12.5px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="${escapeHtmlSafe(nameStr)}">
                                ${escapeHtmlSafe(nameStr)}
                            </span>
                        </div>
                        <div style="display:flex;align-items:center;gap:5px;flex-shrink:0;">
                            ${tokEst ? `<span class="mpm-tag">~${tokEst}T</span>` : ''}
                            <span class="mpm-tag ${ord.enabled ? 'mpm-tag-ok' : ''}">${ord.enabled ? '启用' : (isDiv ? '分隔' : '静默')}</span>
                            ${(!isPure && contentStr.trim()) ? `
                                <button type="button" class="mpm-btn mpm-btn-sm mpm-peek-btn" data-peek-id="${escapeHtmlSafe(p.identifier)}">
                                    ${isPeeking ? '收起' : '👁️'}
                                </button>
                            ` : ''}
                        </div>
                    </div>
                    ${isPeeking ? `<div class="mpm-prompt-snippet">${escapeHtmlSafe(contentStr)}</div>` : ''}
                </div>
            `;
        }).join('');

        previewTabHtml = `
            <div class="mpm-section-label">
                <span>🩺 检视对象：${escapeHtmlSafe(mergedPreviewResult ? (uiState.mergedName || '待保存合并草稿') : activeMerged.presetName)}</span>
                <span>共 ${ordList.length} 个顺序节点</span>
            </div>
            <div class="mpm-filter-bar">
                <button type="button" class="mpm-filter-pill ${mode === 'all' ? 'active' : ''}" data-fmode="all">全部节点</button>
                <button type="button" class="mpm-filter-pill ${mode === 'enabled' ? 'active' : ''}" data-fmode="enabled">仅看启用中</button>
                <button type="button" class="mpm-filter-pill ${mode === 'depth' ? 'active' : ''}" data-fmode="depth">仅看 @D 深度注入</button>
                <button type="button" class="mpm-filter-pill ${mode === 'prefill' ? 'active' : ''}" data-fmode="prefill">仅看 Assistant 预填充</button>
            </div>
            <input type="text" id="mpm-preview-search-input" class="mpm-input" style="min-height:36px;" placeholder="🔍 搜索提示词标题或正文关键词..." value="${escapeHtmlSafe(uiState.previewSearchQuery)}" />
            <div class="mpm-queue-list">
                ${rowsHtml || '<div class="mpm-empty">当前筛选条件下没有匹配的提示词节点</div>'}
            </div>
        `;
    }

    // --- Tab 3: Live Non-Destructive Layer Lifecycle Manager ---
    let layersTabHtml = '';
    if (activeMerged) {
        const orderSlot = (activeMerged.presetObj.prompt_order || []).find(x => Number(x?.character_id) === 100001)
            || (activeMerged.presetObj.prompt_order || [])[0];
        const orderStateMap = new Map((orderSlot?.order || []).map(e => [e.identifier, Boolean(e.enabled)]));
        const promptObjMap = new Map((activeMerged.presetObj.prompts || []).map(p => [p.identifier, p]));
        const regexObjMap = new Map((activeMerged.presetObj.extensions?.regex_scripts || []).map(r => [r.id, r]));
        const enabledLayerCount = activeMerged.meta.layers.filter(l => l.enabled !== false).length;
        const canUninstallLayer = activeMerged.meta.layers.length > 1;

        layersTabHtml = `
            <div class="mpm-audit-box" style="background:var(--mpm-accent-soft);border-color:color-mix(in srgb, var(--mpm-accent) 42%, transparent);">
                <div class="mpm-audit-title" style="color:var(--mpm-accent-ink);">
                    <span>🎛️ 当前激活：${escapeHtmlSafe(activeMerged.presetName)}</span>
                    <span>${enabledLayerCount}/${activeMerged.meta.layers.length} 层生效</span>
                </div>
                <div style="color:var(--mpm-ink);opacity:0.9;">
                    支持整层一键热开关、展开单条微调提示词与配套正则、一键无损卸载某个不想要的子图层，或在此基础上继续追加新预设。
                </div>
                <div style="margin-top:6px;display:flex;flex-wrap:wrap;gap:8px;">
                    <button type="button" class="mpm-btn mpm-btn-accent mpm-btn-sm" id="mpm-append-onto-current-btn">
                        ➕ 在此预设基础上继续叠加新预设
                    </button>
                </div>
            </div>
            <div class="mpm-queue-list">
                ${activeMerged.meta.layers.map((layer, idx) => {
                    const isExpanded = uiState.expandedLayerIds.has(layer.id);
                    const subPrompts = (layer.promptIds || [])
                        .map(pid => ({ id: pid, prompt: promptObjMap.get(pid), enabled: orderStateMap.get(pid) ?? false }))
                        .filter(x => x.prompt);
                    const subRegexes = (layer.regexIds || [])
                        .map(rid => ({ id: rid, rx: regexObjMap.get(rid) }))
                        .filter(x => x.rx);
                    const activeSubCount = subPrompts.filter(x => x.enabled).length;
                    const activeRxCount = subRegexes.filter(x => !x.rx.disabled).length;
                    const layerTokEst = subPrompts
                        .filter(x => x.enabled)
                        .reduce((acc, x) => acc + estimateTokenCountRough(x.prompt.content), 0);

                    return `
                        <div class="mpm-layer-card">
                            <div class="mpm-layer-row">
                                <div style="min-width:0;flex:1;">
                                    <div style="font-size:14px;font-weight:650;display:flex;align-items:center;gap:7px;">
                                        <span class="mpm-index-badge">#${idx + 1}</span>
                                        <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtmlSafe(layer.label)}</span>
                                    </div>
                                    <div class="mpm-card-meta" style="margin-top:6px;">
                                        ${layer.isSkeleton ? '<span class="mpm-tag mpm-tag-primary">⚓ 主基底</span>' : '<span class="mpm-tag">叠加层</span>'}
                                        <span class="mpm-tag">提示词 ${activeSubCount}/${subPrompts.length}</span>
                                        ${subRegexes.length > 0 ? `<span class="mpm-tag">正则 ${activeRxCount}/${subRegexes.length}</span>` : ''}
                                        <span class="mpm-tag">~${layerTokEst}T</span>
                                        ${(subPrompts.length > 0 || subRegexes.length > 0) ? `
                                            <button type="button" class="mpm-btn mpm-btn-sm mpm-expand-layer-btn" data-layer-id="${escapeHtmlSafe(layer.id)}" style="min-height:24px;padding:1px 8px;">
                                                ${isExpanded ? '▲ 收起' : '▼ 展开微调'}
                                            </button>
                                        ` : ''}
                                        ${canUninstallLayer ? `
                                            <button type="button" class="mpm-btn mpm-btn-danger mpm-btn-sm mpm-uninstall-layer-btn" data-layer-id="${escapeHtmlSafe(layer.id)}" style="min-height:24px;padding:1px 7px;" title="从合并预设中干净卸载此图层">
                                                🗑️ 卸载
                                            </button>
                                        ` : ''}
                                    </div>
                                </div>
                                <label class="mpm-switch" title="一键整层启停">
                                    <input type="checkbox" class="mpm-live-layer-switch" data-layer-id="${escapeHtmlSafe(layer.id)}" ${layer.enabled !== false ? 'checked' : ''} />
                                    <span class="mpm-slider"></span>
                                </label>
                            </div>
                            ${isExpanded ? `
                                <div class="mpm-subitems-list">
                                    ${subPrompts.length > 0 ? `
                                        <div class="mpm-sub-group-title">
                                            <span>📝 本层提示词条目 (${subPrompts.length})</span>
                                        </div>
                                        ${subPrompts.map((sp) => {
                                            const isPeeking = uiState.peekPromptIds.has(sp.id);
                                            const textBody = String(sp.prompt.content || '');
                                            return `
                                                <div class="mpm-subitem-row">
                                                    <div class="mpm-subitem-head">
                                                        <span class="mpm-subitem-name" title="${escapeHtmlSafe(sp.prompt.name || sp.id)}">${escapeHtmlSafe(sp.prompt.name || sp.id)}</span>
                                                        <div style="display:flex;align-items:center;gap:6px;flex-shrink:0;">
                                                            ${textBody.trim() ? `
                                                                <button type="button" class="mpm-btn mpm-btn-sm mpm-peek-btn" data-peek-id="${escapeHtmlSafe(sp.id)}" style="min-height:22px;padding:1px 6px;font-size:10.5px;">
                                                                    ${isPeeking ? '收起' : '👁️'}
                                                                </button>
                                                            ` : ''}
                                                            <input type="checkbox" class="mpm-subprompt-check" data-layer-id="${escapeHtmlSafe(layer.id)}" data-prompt-id="${escapeHtmlSafe(sp.id)}" ${sp.enabled ? 'checked' : ''} style="width:17px;height:17px;accent-color:var(--mpm-ok);cursor:pointer;" />
                                                        </div>
                                                    </div>
                                                    ${isPeeking ? `<div class="mpm-prompt-snippet">${escapeHtmlSafe(textBody)}</div>` : ''}
                                                </div>
                                            `;
                                        }).join('')}
                                    ` : ''}

                                    ${subRegexes.length > 0 ? `
                                        <div class="mpm-sub-group-title" style="margin-top:6px;">
                                            <span>🧬 本层配套预设正则 (${subRegexes.length})</span>
                                        </div>
                                        ${subRegexes.map((sr) => {
                                            const rxKey = `rx:${sr.id}`;
                                            const isPeeking = uiState.peekPromptIds.has(rxKey);
                                            return `
                                                <div class="mpm-subitem-row">
                                                    <div class="mpm-subitem-head">
                                                        <span class="mpm-subitem-name" title="${escapeHtmlSafe(sr.rx.scriptName || sr.id)}">${escapeHtmlSafe(sr.rx.scriptName || sr.id)}</span>
                                                        <div style="display:flex;align-items:center;gap:6px;flex-shrink:0;">
                                                            <button type="button" class="mpm-btn mpm-btn-sm mpm-peek-btn" data-peek-id="${escapeHtmlSafe(rxKey)}" style="min-height:22px;padding:1px 6px;font-size:10.5px;">
                                                                ${isPeeking ? '收起' : '规则'}
                                                            </button>
                                                            <input type="checkbox" class="mpm-subregex-check" data-layer-id="${escapeHtmlSafe(layer.id)}" data-regex-id="${escapeHtmlSafe(sr.id)}" ${!sr.rx.disabled ? 'checked' : ''} style="width:17px;height:17px;accent-color:var(--mpm-ok);cursor:pointer;" />
                                                        </div>
                                                    </div>
                                                    ${isPeeking ? `<div class="mpm-prompt-snippet">查找: ${escapeHtmlSafe(sr.rx.findRegex || '')}\n替换: ${escapeHtmlSafe(sr.rx.replaceString || '')}</div>` : ''}
                                                </div>
                                            `;
                                        }).join('')}
                                    ` : ''}
                                </div>
                            ` : ''}
                        </div>
                    `;
                }).join('')}
            </div>
        `;
    } else {
        layersTabHtml = `
            <div class="mpm-empty">
                当前选中的酒馆预设尚未包含多预设图层元数据。<br/><br/>
                请先在 <b>「➕ 组合工作台」</b> 导入或点选多个预设，点击底部「🚀 一键无冲突合并且启用」，之后即可在这里对任意子预设进行热插拔、单条微调或无损卸载！
            </div>
        `;
    }

    const activeBodyHtml = uiState.activeTab === 'merge'
        ? mergeTabHtml
        : (uiState.activeTab === 'preview' ? previewTabHtml : layersTabHtml);

    modalBackdropEl.innerHTML = `
        <div class="mpm-modal" role="dialog" aria-modal="true">
            <div class="mpm-sheet-grabber"></div>
            <div class="mpm-header">
                <div class="mpm-title-wrap">
                    <h3 class="mpm-title">
                        <span>🧩 多预设无冲突叠加器</span>
                        <span class="mpm-ver-chip">v2.0</span>
                    </h3>
                    <span class="mpm-subtitle">5区拓扑归位 · 尾置双&lt;think&gt;仲裁 · 反代防劫持 · 图层热插拔与无损卸载</span>
                </div>
                <button type="button" class="mpm-close-btn" id="mpm-close-modal-btn" aria-label="关闭">✕</button>
            </div>

            ${uiState.notice ? `
                <div class="mpm-notice-bar is-${escapeHtmlSafe(uiState.notice.type)}">
                    <span>${escapeHtmlSafe(uiState.notice.text)}</span>
                    <button type="button" class="mpm-btn mpm-btn-sm" id="mpm-dismiss-notice-btn" style="min-height:22px;padding:0 6px;">✕</button>
                </div>
            ` : ''}

            <div class="mpm-tabs">
                <button type="button" class="mpm-tab ${uiState.activeTab === 'merge' ? 'active' : ''}" data-tab="merge">
                    <span>➕ 组合工作台</span>
                    ${uiState.queue.length ? `<span class="mpm-tab-count">${uiState.queue.length}</span>` : ''}
                </button>
                <button type="button" class="mpm-tab ${uiState.activeTab === 'preview' ? 'active' : ''}" data-tab="preview">
                    <span>🩺 诊断与时间线</span>
                </button>
                <button type="button" class="mpm-tab ${uiState.activeTab === 'layers' ? 'active' : ''}" data-tab="layers">
                    <span>🎛️ 图层热管理</span>
                    ${activeMerged ? `<span class="mpm-tab-count">${activeMerged.meta.layers.length}</span>` : ''}
                </button>
            </div>

            <div class="mpm-body">
                ${activeBodyHtml}
            </div>

            ${uiState.activeTab === 'merge' ? `
                <div class="mpm-footer">
                    <button type="button" class="mpm-btn mpm-btn-secondary" id="mpm-export-json-btn" ${enabledQueue.length === 0 ? 'disabled' : ''}>
                        💾 导出 JSON
                    </button>
                    <button type="button" class="mpm-btn mpm-btn-primary" id="mpm-apply-merge-btn" ${enabledQueue.length === 0 ? 'disabled' : ''}>
                        🚀 一键无冲突合并且启用
                    </button>
                </div>
            ` : `
                <div class="mpm-footer">
                    ${uiState.activeTab === 'preview' && enabledQueue.length > 0 ? `
                        <button type="button" class="mpm-btn mpm-btn-secondary" id="mpm-back-to-merge-btn">← 返回调整队列</button>
                        <button type="button" class="mpm-btn mpm-btn-primary" id="mpm-apply-merge-btn">🚀 确认合并且启用</button>
                    ` : `
                        <button type="button" class="mpm-btn mpm-btn-secondary" id="mpm-done-btn" style="flex:1;">完成返回</button>
                    `}
                </div>
            `}
        </div>
    `;

    const newBody = modalBackdropEl.querySelector('.mpm-body');
    if (preserveScroll && newBody) {
        newBody.scrollTop = savedScrollTop;
    }

    bindModalEvents();
}

function bindModalEvents() {
    if (!modalBackdropEl) return;

    modalBackdropEl.querySelector('#mpm-close-modal-btn')?.addEventListener('click', closeMergerModal);
    modalBackdropEl.querySelector('#mpm-done-btn')?.addEventListener('click', closeMergerModal);
    modalBackdropEl.querySelector('#mpm-dismiss-notice-btn')?.addEventListener('click', () => {
        uiState.notice = null;
        renderModalContents(true);
    });

    modalBackdropEl.querySelectorAll('.mpm-tab').forEach((btn) => {
        btn.addEventListener('click', () => {
            uiState.activeTab = btn.dataset.tab;
            renderModalContents(false);
        });
    });

    modalBackdropEl.querySelector('#mpm-jump-preview-btn')?.addEventListener('click', () => {
        uiState.activeTab = 'preview';
        renderModalContents(false);
    });

    modalBackdropEl.querySelector('#mpm-back-to-merge-btn')?.addEventListener('click', () => {
        uiState.activeTab = 'merge';
        renderModalContents(false);
    });

    // Batch file upload
    const fileInput = modalBackdropEl.querySelector('#mpm-hidden-file-input');
    modalBackdropEl.querySelector('#mpm-pick-files-btn')?.addEventListener('click', () => {
        fileInput?.click();
    });

    fileInput?.addEventListener('change', async (e) => {
        const files = Array.from(e.target.files || []);
        if (!files.length) return;

        let added = 0;
        for (const file of files) {
            try {
                const text = await file.text();
                const json = parseJsonTextSafe(text);
                const baseLabel = file.name.replace(/\.(dsh-preset\.json|apreset\.json|json|settings|txt)$/i, '').trim() || '导入预设';
                normalizeInputPreset(json, baseLabel);
                uiState.queue.push({
                    id: generateUuid(),
                    label: baseLabel,
                    sourceType: 'file',
                    enabled: true,
                    isParamBase: uiState.queue.length === 0,
                    rawData: json,
                });
                added += 1;
            } catch (err) {
                notifyBoth('error', `解析 "${file.name}" 失败：${err.message}`);
            }
        }
        e.target.value = '';
        if (added > 0) {
            syncAutoMergedName();
            notifyBoth('success', `已批量载入 ${added} 个预设文件`);
            renderModalContents(true);
        }
    });

    // Paste JSON
    modalBackdropEl.querySelector('#mpm-toggle-paste-btn')?.addEventListener('click', () => {
        uiState.showPasteBox = !uiState.showPasteBox;
        renderModalContents(true);
    });
    modalBackdropEl.querySelector('#mpm-cancel-paste-btn')?.addEventListener('click', () => {
        uiState.showPasteBox = false;
        renderModalContents(true);
    });
    modalBackdropEl.querySelector('#mpm-confirm-paste-btn')?.addEventListener('click', () => {
        const nameEl = modalBackdropEl.querySelector('#mpm-paste-name-input');
        const textEl = modalBackdropEl.querySelector('#mpm-paste-json-textarea');
        try {
            const parsed = parseJsonTextSafe(textEl?.value || '');
            const label = String(nameEl?.value || '').trim() || parsed?.name || parsed?.metadata?.name || `粘贴预设${uiState.queue.length + 1}`;
            normalizeInputPreset(parsed, label);
            uiState.queue.push({
                id: generateUuid(),
                label,
                sourceType: 'paste',
                enabled: true,
                isParamBase: uiState.queue.length === 0,
                rawData: parsed,
            });
            uiState.showPasteBox = false;
            syncAutoMergedName();
            notifyBoth('success', `已加入粘贴预设「${label}」`);
            renderModalContents(true);
        } catch (err) {
            notifyBoth('error', `JSON 解析失败：${err.message}`);
        }
    });

    // Save & Load Recipes
    modalBackdropEl.querySelector('#mpm-save-recipe-btn')?.addEventListener('click', async () => {
        const defaultName = uiState.mergedName || uiState.queue.map(q => q.label).join('+').slice(0, 24);
        const rName = await askInputDialog('保存常用多预设配方', '以后可一键载入整套预设队列与参数基底设置：', defaultName);
        if (typeof rName !== 'string' || !rName.trim()) return;

        const recipes = loadSavedRecipes();
        recipes.unshift({
            id: generateUuid(),
            name: rName.trim(),
            savedAt: new Date().toISOString(),
            options: deepClone(uiState.options),
            items: uiState.queue.map(q => ({
                label: q.label,
                sourceType: q.sourceType,
                enabled: q.enabled,
                isParamBase: q.isParamBase,
                // For installed presets, resolve live copy on load if available, keeping snapshot fallback
                rawData: deepClone(q.rawData),
            })),
        });
        if (recipes.length > 20) recipes.length = 20;
        persistSavedRecipes(recipes);
        notifyBoth('success', `已保存组合配方「${rName.trim()}」`);
        renderModalContents(true);
    });

    modalBackdropEl.querySelectorAll('[data-load-recipe]').forEach((pill) => {
        pill.addEventListener('click', (e) => {
            const delAttr = e.target instanceof Element ? e.target.getAttribute('data-del-recipe') : null;
            const recipes = loadSavedRecipes();
            if (delAttr !== null) {
                e.stopPropagation();
                const dIdx = Number(delAttr);
                const removed = recipes.splice(dIdx, 1)[0];
                persistSavedRecipes(recipes);
                setModalNotice('info', `已移除配方「${removed?.name || ''}」`);
                renderModalContents(true);
                return;
            }
            const rIdx = Number(pill.getAttribute('data-load-recipe'));
            const rcp = recipes[rIdx];
            if (!rcp || !Array.isArray(rcp.items)) return;

            const pm = getOpenAIPresetManager();
            uiState.queue = rcp.items.map((it) => {
                const liveInstalled = it.sourceType === 'installed' ? pm?.getCompletionPresetByName?.(it.label) : null;
                return {
                    id: generateUuid(),
                    label: it.label,
                    sourceType: it.sourceType,
                    enabled: it.enabled !== false,
                    isParamBase: Boolean(it.isParamBase),
                    rawData: deepClone(liveInstalled || it.rawData),
                };
            });
            if (isPlainObject(rcp.options)) {
                Object.assign(uiState.options, rcp.options);
            }
            uiState.mergedName = sanitizePresetNameLocal(rcp.name);
            uiState.nameManuallyEdited = true;
            setModalNotice('success', `已载入配方「${rcp.name}」（同名酒馆预设已自动同步最新内容）`);
            renderModalContents(true);
        });
    });

    // Quick-Pick Chips
    const chipSearchEl = modalBackdropEl.querySelector('#mpm-chip-search-input');
    chipSearchEl?.addEventListener('input', (e) => {
        uiState.chipSearchQuery = e.target.value;
        const pos = e.target.selectionStart;
        renderModalContents(true);
        const nextInput = modalBackdropEl?.querySelector('#mpm-chip-search-input');
        if (nextInput) {
            nextInput.focus();
            try { nextInput.setSelectionRange(pos, pos); } catch {}
        }
    });

    modalBackdropEl.querySelectorAll('.mpm-preset-chip').forEach((chip) => {
        chip.addEventListener('click', () => {
            const name = chip.dataset.chipPreset;
            if (!name) return;
            const existingIdx = uiState.queue.findIndex(q => q.sourceType === 'installed' && q.label === name);
            if (existingIdx !== -1) {
                uiState.queue.splice(existingIdx, 1);
                if (uiState.queue.length > 0 && !uiState.queue.some(q => q.isParamBase)) {
                    uiState.queue[0].isParamBase = true;
                }
            } else {
                const pm = getOpenAIPresetManager();
                const presetData = pm?.getCompletionPresetByName?.(name);
                if (!presetData) {
                    notifyBoth('error', `无法读取预设 "${name}"`);
                    return;
                }
                uiState.queue.push({
                    id: generateUuid(),
                    label: name,
                    sourceType: 'installed',
                    enabled: true,
                    isParamBase: uiState.queue.length === 0,
                    rawData: deepClone(presetData),
                });
            }
            syncAutoMergedName();
            renderModalContents(true);
        });
    });

    modalBackdropEl.querySelector('#mpm-clear-queue-btn')?.addEventListener('click', () => {
        uiState.queue = [];
        uiState.nameManuallyEdited = false;
        syncAutoMergedName();
        renderModalContents(true);
    });

    modalBackdropEl.querySelectorAll('.mpm-item-toggle').forEach((chk) => {
        chk.addEventListener('change', () => {
            const idx = Number(chk.dataset.idx);
            if (uiState.queue[idx]) {
                uiState.queue[idx].enabled = chk.checked;
                syncAutoMergedName();
                renderModalContents(true);
            }
        });
    });

    modalBackdropEl.querySelectorAll('.mpm-icon-btn[data-action]').forEach((btn) => {
        btn.addEventListener('click', async () => {
            const idx = Number(btn.dataset.idx);
            const action = btn.dataset.action;
            if (!uiState.queue[idx]) return;

            if (action === 'rename') {
                const nextLabel = await askInputDialog('修改图层简称', '用于前缀标注与图层面板展示：', uiState.queue[idx].label);
                if (typeof nextLabel === 'string' && nextLabel.trim()) {
                    uiState.queue[idx].label = nextLabel.trim();
                    syncAutoMergedName();
                }
            } else if (action === 'param') {
                uiState.queue.forEach((q, i) => { q.isParamBase = i === idx; });
                setModalNotice('info', `已将「${uiState.queue[idx].label}」设为采样温度与尾置预填充主基准`);
            } else if (action === 'up' && idx > 0) {
                const tmp = uiState.queue[idx - 1];
                uiState.queue[idx - 1] = uiState.queue[idx];
                uiState.queue[idx] = tmp;
                syncAutoMergedName();
            } else if (action === 'down' && idx < uiState.queue.length - 1) {
                const tmp = uiState.queue[idx + 1];
                uiState.queue[idx + 1] = uiState.queue[idx];
                uiState.queue[idx] = tmp;
                syncAutoMergedName();
            } else if (action === 'remove') {
                uiState.queue.splice(idx, 1);
                if (uiState.queue.length > 0 && !uiState.queue.some(q => q.isParamBase)) {
                    uiState.queue[0].isParamBase = true;
                }
                syncAutoMergedName();
            }
            renderModalContents(true);
        });
    });

    const nameInputEl = modalBackdropEl.querySelector('#mpm-merged-name-input');
    nameInputEl?.addEventListener('input', (e) => {
        uiState.mergedName = e.target.value;
        uiState.nameManuallyEdited = Boolean(e.target.value.trim());
    });
    nameInputEl?.addEventListener('change', () => {
        renderModalContents(true);
    });

    modalBackdropEl.querySelector('#mpm-toggle-strategy-btn')?.addEventListener('click', () => {
        uiState.showAdvancedStrategy = !uiState.showAdvancedStrategy;
        renderModalContents(true);
    });

    modalBackdropEl.querySelectorAll('input[data-opt]').forEach((chk) => {
        chk.addEventListener('change', () => {
            const key = chk.dataset.opt;
            uiState.options[key] = chk.checked;
            if (key === 'mergeRegexScripts') {
                uiState.options.mergeTavernHelper = chk.checked;
            }
            renderModalContents(true);
        });
    });

    // Timeline filter pills & search
    modalBackdropEl.querySelectorAll('.mpm-filter-pill[data-fmode]').forEach((pill) => {
        pill.addEventListener('click', () => {
            uiState.previewFilterMode = pill.dataset.fmode;
            renderModalContents(true);
        });
    });

    const previewSearchEl = modalBackdropEl.querySelector('#mpm-preview-search-input');
    previewSearchEl?.addEventListener('input', (e) => {
        uiState.previewSearchQuery = e.target.value;
        const pos = e.target.selectionStart;
        renderModalContents(true);
        const nextInput = modalBackdropEl?.querySelector('#mpm-preview-search-input');
        if (nextInput) {
            nextInput.focus();
            try { nextInput.setSelectionRange(pos, pos); } catch {}
        }
    });

    modalBackdropEl.querySelectorAll('.mpm-peek-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
            const pid = btn.dataset.peekId;
            if (!pid) return;
            if (uiState.peekPromptIds.has(pid)) uiState.peekPromptIds.delete(pid);
            else uiState.peekPromptIds.add(pid);
            renderModalContents(true);
        });
    });

    // Export JSON
    modalBackdropEl.querySelector('#mpm-export-json-btn')?.addEventListener('click', async () => {
        try {
            const targetName = sanitizePresetNameLocal(uiState.mergedName.trim() || '叠加合并预设');
            const { preset } = mergePresetsEngine(uiState.queue, {
                ...uiState.options,
                mergedName: targetName,
            });
            await exportPresetJsonNative(`${targetName}.json`, preset);
        } catch (err) {
            notifyBoth('error', err.message);
        }
    });

    // Apply & Activate Merge
    modalBackdropEl.querySelector('#mpm-apply-merge-btn')?.addEventListener('click', async (e) => {
        const btn = e.currentTarget;
        try {
            const rawTargetName = uiState.mergedName.trim() || `叠加预设_${Date.now().toString().slice(-4)}`;
            const targetName = await resolveBackendSanitizedName(rawTargetName);

            const existing = getInstalledPresetNames();
            if (existing.includes(targetName)) {
                const ok = await askConfirmDialog('覆盖同名预设确认', `已存在名为「${targetName}」的预设，继续合并将覆盖它，是否继续？`);
                if (!ok) return;
            }

            btn.disabled = true;
            btn.textContent = '⏳ 正在合并且激活...';

            const { preset, stats } = mergePresetsEngine(uiState.queue, {
                ...uiState.options,
                mergedName: targetName,
            });
            const savedName = await saveAndActivatePreset(targetName, preset, { isNewMerge: true });
            const layerTotal = preset?.extensions?.[EXTENSION_KEY]?.layers?.length || stats.sourceCount;
            notifyBoth(
                'success',
                `已启用「${savedName}」（共 ${layerTotal} 个独立图层、${stats.totalCustomPrompts} 条提示词，消解 ${stats.dedupedMarkers + stats.remappedIds + stats.stabilizedDepthInjections + stats.arbitratedPrefills} 处结构与语义冲突）`,
            );
            uiState.activeTab = 'layers';
            renderModalContents(false);
        } catch (err) {
            console.error('[MultiPresetMerger] Merge failed:', err);
            notifyBoth('error', `合并失败：${err.message}`);
            btn.disabled = false;
            btn.textContent = '🚀 一键无冲突合并且启用';
        }
    });

    // Append onto active merged preset
    modalBackdropEl.querySelector('#mpm-append-onto-current-btn')?.addEventListener('click', () => {
        const active = getActiveMergedMetadata();
        if (!active) return;
        uiState.queue = [{
            id: generateUuid(),
            label: active.presetName,
            sourceType: 'installed',
            enabled: true,
            isParamBase: true,
            rawData: deepClone(active.presetObj),
        }];
        uiState.nameManuallyEdited = false;
        syncAutoMergedName();
        uiState.activeTab = 'merge';
        setModalNotice('info', `已载入「${active.presetName}」（包含的 ${active.meta.layers.length} 个子图层将完整保留），请继续添加新预设`);
        renderModalContents(false);
    });

    // Expand / collapse layer sub-items
    modalBackdropEl.querySelectorAll('.mpm-expand-layer-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
            const lid = btn.dataset.layerId;
            if (uiState.expandedLayerIds.has(lid)) uiState.expandedLayerIds.delete(lid);
            else uiState.expandedLayerIds.add(lid);
            renderModalContents(true);
        });
    });

    // Cleanly uninstall a layer from an active merged preset
    modalBackdropEl.querySelectorAll('.mpm-uninstall-layer-btn').forEach((btn) => {
        btn.addEventListener('click', async () => {
            const layerId = btn.dataset.layerId;
            const active = getActiveMergedMetadata();
            if (!active || !layerId) return;
            const targetLayer = active.meta.layers.find(l => l.id === layerId);
            if (!targetLayer) return;

            const ok = await askConfirmDialog(
                '卸载子预设图层确认',
                `确定从「${active.presetName}」中彻底移除子图层「${targetLayer.label}」及其附带的全部提示词与正则吗？`,
            );
            if (!ok) return;

            try {
                const updated = deepClone(active.presetObj);
                removeLayerFromMergedPreset(updated, layerId);
                await saveAndActivatePreset(active.presetName, updated, { isNewMerge: false });
                notifyBoth('success', `已从预设中干净卸载图层「${targetLayer.label}」`);
                renderModalContents(true);
            } catch (err) {
                notifyBoth('error', `卸载失败：${err.message}`);
            }
        });
    });

    // Live Layer Switch
    modalBackdropEl.querySelectorAll('.mpm-live-layer-switch').forEach((sw) => {
        sw.addEventListener('change', async () => {
            const layerId = sw.dataset.layerId;
            const enable = sw.checked;
            const active = getActiveMergedMetadata();
            if (!active) return;

            try {
                const updated = deepClone(active.presetObj);
                setMergedLayerEnabled(updated, layerId, enable);
                await saveAndActivatePreset(active.presetName, updated, { isNewMerge: false });
                const layerObj = updated.extensions[EXTENSION_KEY].layers.find(l => l.id === layerId);
                setModalNotice('info', `已${enable ? '开启' : '静默'}图层「${layerObj?.label || ''}」`);
                renderModalContents(true);
            } catch (err) {
                notifyBoth('error', `切换图层失败：${err.message}`);
                sw.checked = !enable;
            }
        });
    });

    // Individual sub-prompt toggle
    modalBackdropEl.querySelectorAll('.mpm-subprompt-check').forEach((chk) => {
        chk.addEventListener('change', async () => {
            const layerId = chk.dataset.layerId;
            const promptId = chk.dataset.promptId;
            const enabled = chk.checked;
            const active = getActiveMergedMetadata();
            if (!active) return;

            try {
                const updated = deepClone(active.presetObj);
                setSingleLayerPromptEnabled(updated, layerId, promptId, enabled);
                await saveAndActivatePreset(active.presetName, updated, { isNewMerge: false });
                renderModalContents(true);
            } catch (err) {
                notifyBoth('error', `切换条目失败：${err.message}`);
                chk.checked = !enabled;
            }
        });
    });

    // Individual sub-regex toggle
    modalBackdropEl.querySelectorAll('.mpm-subregex-check').forEach((chk) => {
        chk.addEventListener('change', async () => {
            const layerId = chk.dataset.layerId;
            const regexId = chk.dataset.regexId;
            const disabled = !chk.checked;
            const active = getActiveMergedMetadata();
            if (!active) return;

            try {
                const updated = deepClone(active.presetObj);
                setSingleLayerRegexDisabled(updated, layerId, regexId, disabled);
                await saveAndActivatePreset(active.presetName, updated, { isNewMerge: false });
                renderModalContents(true);
            } catch (err) {
                notifyBoth('error', `切换正则失败：${err.message}`);
                chk.checked = disabled;
            }
        });
    });
}

// ============================================================================
// Entry Points Injection (Exact TauriTavern v2.5.1 DOM Selectors)
// ============================================================================

function updateInlineStatusBadge() {
    const pill = document.getElementById('mpm-active-layer-pill');
    if (!pill) return;
    const active = getActiveMergedMetadata();
    if (active) {
        const onCount = active.meta.layers.filter(l => l.enabled !== false).length;
        pill.style.display = 'inline-block';
        pill.textContent = `${onCount}/${active.meta.layers.length} 层生效`;
    } else {
        pill.style.display = 'none';
    }
}

function ensureAiConfigButtonMounted() {
    if (document.getElementById('mpm-inline-launcher')) {
        updateInlineStatusBadge();
        return;
    }
    const presetSelect = document.getElementById('settings_preset_openai');
    if (!presetSelect) return;

    const rowContainer = presetSelect.closest('.flex-container.flexNoGap') || presetSelect.parentElement;
    if (!rowContainer || !rowContainer.parentElement) return;

    const bar = document.createElement('div');
    bar.id = 'mpm-inline-launcher';
    bar.className = 'mpm-inline-bar';
    bar.innerHTML = `
        <button type="button" class="mpm-open-btn" id="mpm-open-from-aiconfig">
            <span>🧩 多预设无冲突叠加 / 图层管理</span>
            <span id="mpm-active-layer-pill" class="mpm-layer-pill" style="display:none;"></span>
        </button>
    `;
    rowContainer.insertAdjacentElement('afterend', bar);
    bar.querySelector('#mpm-open-from-aiconfig')?.addEventListener('click', () => openMergerModal());
    updateInlineStatusBadge();
}

function ensureExtensionsMenuEntryMounted() {
    if (document.getElementById('mpm-wand-menu-item')) return;
    const extMenu = document.getElementById('extensionsMenu');
    if (!extMenu) return;

    const item = document.createElement('div');
    item.id = 'mpm-wand-menu-item';
    item.className = 'list-group-item flex-container flexGap5 interactable';
    item.tabIndex = 0;
    item.innerHTML = `
        <div class="fa-solid fa-layer-group extensionsMenuExtensionButton"></div>
        <span>多预设无冲突叠加器</span>
    `;
    item.addEventListener('click', () => {
        extMenu.style.display = 'none';
        openMergerModal();
    });
    extMenu.appendChild(item);
}

function ensureExtensionsDrawerCardMounted() {
    if (document.getElementById('mpm-ext-drawer-settings')) return;
    const container = document.getElementById('extensions_settings2') || document.getElementById('extensions_settings');
    if (!container) return;

    const wrapper = document.createElement('div');
    wrapper.id = 'mpm-ext-drawer-settings';
    wrapper.className = 'extension_container';
    wrapper.innerHTML = `
        <div class="inline-drawer">
            <div class="inline-drawer-toggle inline-drawer-header">
                <b>🧩 多预设无冲突叠加器 (Multi-Preset Merger v2.0)</b>
                <div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div>
            </div>
            <div class="inline-drawer-content">
                <small class="extensions_info">
                    5区拓扑就近锚点对齐、尾置双 &lt;think&gt; 预填充智能仲裁、反代接口防劫持、常用组合配方收藏与独立子图层热插拔/无损卸载。
                </small>
                <div style="margin-top:8px;">
                    <button type="button" class="mpm-open-btn" id="mpm-open-from-ext-drawer">
                        🧩 打开多预设无冲突叠加工作台
                    </button>
                </div>
            </div>
        </div>
    `;
    container.appendChild(wrapper);
    wrapper.querySelector('#mpm-open-from-ext-drawer')?.addEventListener('click', () => openMergerModal());
}

function registerMergerSlashCommand() {
    try {
        const ctx = getSTContext();
        if (ctx?.SlashCommandParser && ctx?.SlashCommand) {
            ctx.SlashCommandParser.addCommandObject(ctx.SlashCommand.fromProps({
                name: 'preset-merge',
                callback: () => {
                    openMergerModal();
                    return '';
                },
                helpString: '打开「多预设无冲突叠加器 v2.0」工作台',
            }));
        }
    } catch {}
}

async function initMultiPresetMerger() {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;

    try {
        if (window.__TAURITAVERN__?.ready) {
            await window.__TAURITAVERN__.ready;
        } else if (window.__TAURITAVERN_MAIN_READY__) {
            await window.__TAURITAVERN_MAIN_READY__;
        }
    } catch {}

    const mountAllEntryPoints = () => {
        ensureAiConfigButtonMounted();
        ensureExtensionsMenuEntryMounted();
        ensureExtensionsDrawerCardMounted();
        updateInlineStatusBadge();
    };

    mountAllEntryPoints();
    registerMergerSlashCommand();

    document.addEventListener('click', (e) => {
        const target = e.target;
        if (!(target instanceof Element)) return;
        if (
            target.closest('#ai-config-button') ||
            target.closest('#extensions-settings-button') ||
            target.closest('#extensionsMenuButton')
        ) {
            setTimeout(mountAllEntryPoints, 60);
            setTimeout(mountAllEntryPoints, 250);
        }
    }, true);

    const ctx = getSTContext();
    if (ctx?.eventSource && ctx?.eventTypes) {
        if (ctx.eventTypes.APP_READY) {
            ctx.eventSource.on(ctx.eventTypes.APP_READY, mountAllEntryPoints);
        }
        if (ctx.eventTypes.PRESET_CHANGED) {
            ctx.eventSource.on(ctx.eventTypes.PRESET_CHANGED, () => {
                setTimeout(updateInlineStatusBadge, 80);
            });
        }
        if (ctx.eventTypes.SETTINGS_UPDATED) {
            ctx.eventSource.on(ctx.eventTypes.SETTINGS_UPDATED, () => {
                setTimeout(mountAllEntryPoints, 100);
            });
        }
    }
}

if (typeof window !== 'undefined') {
    if (typeof window.jQuery === 'function') {
        window.jQuery(() => { initMultiPresetMerger(); });
    } else if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => { initMultiPresetMerger(); });
    } else {
        initMultiPresetMerger();
    }
}

if (typeof globalThis !== 'undefined') {
    globalThis.__MultiPresetMerger = {
        SENSITIVE_CONNECTION_FIELDS,
        parseJsonTextSafe,
        normalizeInputPreset,
        extractActiveOrder,
        detectTrailingAssistantPrefillIds,
        mergePresetsEngine,
        setMergedLayerEnabled,
        setSingleLayerPromptEnabled,
        setSingleLayerRegexDisabled,
        removeLayerFromMergedPreset,
    };
}
if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
        SENSITIVE_CONNECTION_FIELDS,
        parseJsonTextSafe,
        normalizeInputPreset,
        extractActiveOrder,
        detectTrailingAssistantPrefillIds,
        mergePresetsEngine,
        setMergedLayerEnabled,
        setSingleLayerPromptEnabled,
        setSingleLayerRegexDisabled,
        removeLayerFromMergedPreset,
    };
}
