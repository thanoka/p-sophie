"use client";
import { useEffect, useRef, useState } from "react";
import type { MessengerMessage } from "./sophieMessengerController";
import { fetchLiveAssistantReply, type AssistantClientResult } from "./liveAssistantClient";

export function useLiveAssistantAnswers(messages: readonly MessengerMessage[], contextKey: string, enabled: boolean) {
  const [answers, setAnswers] = useState<Record<string, AssistantClientResult | { status: "pending" }>>({});
  const controllers = useRef(new Map<string, AbortController>()), started = useRef(new Set<string>()), mounted = useRef(false);
  const cache = useRef(new Map<string, AssistantClientResult | { status: "pending" }>());
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => () => { for (const [key, controller] of controllers.current) { controller.abort(); started.current.delete(key); } controllers.current.clear(); }, [contextKey, enabled]);
  useEffect(() => {
    if (!enabled) return;
    for (const message of messages) {
      const key = `${contextKey}:${message.id}`;
      if (!message.liveRequest || started.current.has(key)) continue;
      const controller = new AbortController(); controllers.current.set(key, controller); started.current.add(key);
      cache.current.set(key, { status: "pending" }); setAnswers(Object.fromEntries(cache.current));
      void fetchLiveAssistantReply(message.liveRequest, AbortSignal.any([controller.signal, AbortSignal.timeout(40000)])).then(result => {
        if (!mounted.current || controllers.current.get(key) !== controller) return;
        cache.current.delete(key); cache.current.set(key, result);
        while (cache.current.size > 144) {
          const oldest = [...cache.current].find(([, value]) => value.status !== "pending")?.[0];
          if (!oldest) break;
          cache.current.delete(oldest); started.current.delete(oldest);
        }
        setAnswers(Object.fromEntries(cache.current));
      }).finally(() => { if (controllers.current.get(key) === controller) controllers.current.delete(key); });
    }
  }, [messages, contextKey, enabled]);
  return answers;
}
