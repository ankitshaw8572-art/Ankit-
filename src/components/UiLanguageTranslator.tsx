import React, { useEffect, useRef } from 'react';
import type { SupportedLanguage } from '../../shared/types.ts';
import { getAuthToken } from '../lib/api.ts';
import { getCachedUiTranslation, saveLanguageCacheEntries } from '../lib/i18n.ts';

interface UiLanguageTranslatorProps {
  language: SupportedLanguage;
}

const SKIP_TAGS = new Set([
  'SCRIPT',
  'STYLE',
  'NOSCRIPT',
  'SVG',
  'PATH',
  'INPUT',
  'TEXTAREA',
  'SELECT',
  'OPTION',
  'CODE',
  'PRE',
]);

function shouldSkipElement(el: Element | null): boolean {
  if (!el) return true;
  let cur: Element | null = el;
  while (cur) {
    if (SKIP_TAGS.has(cur.tagName)) return true;
    if (
      cur.classList.contains('notranslate') ||
      cur.classList.contains('font-mono') ||
      cur.hasAttribute('data-no-translate') ||
      cur.hasAttribute('data-i18n-native')
    ) {
      return true;
    }
    cur = cur.parentElement;
  }
  return false;
}

function isTranslatableUiText(raw: string): boolean {
  const clean = raw.trim();
  if (clean.length < 2 || clean.length > 260) return false;
  // Must contain Latin letters (source UI strings are in English)
  if (!/[A-Za-z]{2,}/.test(clean)) return false;
  // Skip IDs, emails, URLs, pure timestamps, sizes
  if (/^(ADM|AGT|WRK|CMP|TXN|RCH|NTF|EML)[-\d]+$/i.test(clean)) return false;
  if (/^https?:\/\//i.test(clean)) return false;
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) return false;
  if (/^\d[\d\s.,:/-]*\s*(GB|MB|KB|TB|B|IST|UTC|AM|PM|ms|s)$/i.test(clean)) return false;
  return true;
}

export const UiLanguageTranslator: React.FC<UiLanguageTranslatorProps> = ({ language }) => {
  const originalTextMapRef = useRef<WeakMap<Text, string>>(new WeakMap());
  const appliedValueMapRef = useRef<WeakMap<Text, string>>(new WeakMap());
  const inFlightBatchRef = useRef<Set<string>>(new Set());
  const failedTextsRef = useRef<Set<string>>(new Set());
  const quotaCooldownUntilRef = useRef<number>(0);
  const applyingRef = useRef(false);

  useEffect(() => {
    const lang = language || 'English';
    document.documentElement.lang = lang === 'English' ? 'en' : lang;

    const applyTranslationPass = async () => {
      if (!document.body) return;

      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      const nodes: Text[] = [];
      let current = walker.nextNode();
      while (current) {
        if (current.nodeType === Node.TEXT_NODE) {
          nodes.push(current as Text);
        }
        current = walker.nextNode();
      }

      if (lang === 'English') {
        applyingRef.current = true;
        try {
          for (const node of nodes) {
            const orig = originalTextMapRef.current.get(node);
            const lastApplied = appliedValueMapRef.current.get(node);
            if (
              orig !== undefined &&
              lastApplied !== undefined &&
              node.nodeValue === lastApplied &&
              node.nodeValue !== orig
            ) {
              node.nodeValue = orig;
            }
            appliedValueMapRef.current.delete(node);
          }
        } finally {
          applyingRef.current = false;
        }
        return;
      }

      const missingSet = new Set<string>();
      const pendingNodes: Array<{ node: Text; orig: string; trimmed: string }> = [];

      applyingRef.current = true;
      try {
        for (const node of nodes) {
          if (shouldSkipElement(node.parentElement)) continue;
          const val = node.nodeValue || '';
          let orig = originalTextMapRef.current.get(node);
          const lastApplied = appliedValueMapRef.current.get(node);

          if (orig === undefined) {
            orig = val;
            originalTextMapRef.current.set(node, orig);
          } else if (lastApplied !== undefined && val !== lastApplied && val !== orig) {
            // React rendered fresh source text into this node
            orig = val;
            originalTextMapRef.current.set(node, orig);
          }

          if (!isTranslatableUiText(orig)) continue;
          const trimmed = orig.trim();
          const cached = getCachedUiTranslation(trimmed, lang);

          if (cached) {
            const leading = orig.match(/^\s*/)?.[0] || '';
            const trailing = orig.match(/\s*$/)?.[0] || '';
            const nextVal = `${leading}${cached}${trailing}`;
            if (node.nodeValue !== nextVal) {
              node.nodeValue = nextVal;
            }
            appliedValueMapRef.current.set(node, nextVal);
          } else {
            pendingNodes.push({ node, orig, trimmed });
            const key = `${lang}::${trimmed}`;
            if (!inFlightBatchRef.current.has(key) && !failedTextsRef.current.has(key)) {
              missingSet.add(trimmed);
            }
          }
        }
      } finally {
        applyingRef.current = false;
      }

      if (Date.now() < quotaCooldownUntilRef.current) return;

      const missingList = Array.from(missingSet).slice(0, 50);
      if (missingList.length === 0) return;

      for (const item of missingList) {
        inFlightBatchRef.current.add(`${lang}::${item}`);
      }

      try {
        const token = getAuthToken();
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (token) headers.Authorization = `Bearer ${token}`;

        const resp = await fetch('/api/i18n/translate-batch', {
          method: 'POST',
          headers,
          body: JSON.stringify({ texts: missingList, targetLang: lang }),
        });

        if (resp.status === 429) {
          quotaCooldownUntilRef.current = Date.now() + 10 * 60 * 1000;
          return;
        }
        if (!resp.ok) {
          quotaCooldownUntilRef.current = Date.now() + 60 * 1000;
          for (const item of missingList) failedTextsRef.current.add(`${lang}::${item}`);
          return;
        }

        const res = (await resp.json()) as { translations?: Record<string, string> };

        if (res?.translations && typeof res.translations === 'object') {
          saveLanguageCacheEntries(lang, res.translations);
          for (const item of missingList) {
            if (!res.translations[item]) {
              failedTextsRef.current.add(`${lang}::${item}`);
            }
          }
          applyingRef.current = true;
          try {
            for (const entry of pendingNodes) {
              const translated =
                res.translations[entry.trimmed] || getCachedUiTranslation(entry.trimmed, lang);
              if (!translated) continue;
              const leading = entry.orig.match(/^\s*/)?.[0] || '';
              const trailing = entry.orig.match(/\s*$/)?.[0] || '';
              const nextVal = `${leading}${translated}${trailing}`;
              if (entry.node.isConnected && entry.node.nodeValue === entry.orig) {
                entry.node.nodeValue = nextVal;
                appliedValueMapRef.current.set(entry.node, nextVal);
              }
            }
          } finally {
            applyingRef.current = false;
          }
        }
      } catch {
        quotaCooldownUntilRef.current = Date.now() + 60 * 1000;
      } finally {
        for (const item of missingList) {
          inFlightBatchRef.current.delete(`${lang}::${item}`);
        }
      }
    };

    let debounceTimer: number | null = null;
    const schedulePass = () => {
      if (debounceTimer !== null) window.clearTimeout(debounceTimer);
      debounceTimer = window.setTimeout(() => {
        debounceTimer = null;
        void applyTranslationPass();
      }, 500);
    };

    void applyTranslationPass();

    const observer = new MutationObserver(() => {
      if (applyingRef.current) return;
      schedulePass();
    });

    if (document.body) {
      observer.observe(document.body, {
        childList: true,
        subtree: true,
        characterData: true,
      });
    }

    return () => {
      observer.disconnect();
      if (debounceTimer !== null) window.clearTimeout(debounceTimer);
    };
  }, [language]);

  return null;
};
