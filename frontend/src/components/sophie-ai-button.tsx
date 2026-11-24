"use client";

import { useLanguage } from "@/lib/language";

import Image from "next/image";
import { useCallback, useRef } from "react";
import { useSharedAnalysis } from "@/features/intelligence/sophie-ai-experiment/SharedAnalysisProvider";
import { SophieChatDemo } from "@/features/intelligence/sophie-ai-experiment/SophieChatDemo";
import styles from "./sophie-ai-button.module.css";

export function SophieAiButton() {
  const { t } = useLanguage();
  const { open, setOpen } = useSharedAnalysis();
  const trigger = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => { setOpen(false); trigger.current?.focus(); }, [setOpen]);
  return <>
  <SophieChatDemo open={open} onClose={close} />
  <button ref={trigger} type="button" className={styles.button} aria-label={t("Sophie AI")} aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? "sophie-chat-demo" : undefined} onClick={() => setOpen(value => !value)}>
    <span className={styles.label} aria-hidden="true">Sophie AI</span>
    <span className={styles.avatar}>
      <Image src="/meals/girl.png" alt="" width={44} height={44} unoptimized />
    </span>
  </button>
  </>;
}
