import { ArrowLeftRight, Sparkles } from "lucide-react";

import {
  SUPPORTED_LANGUAGES,
  TRANSLATION_TARGETS,
  type LanguageTag,
} from "@app/shared";

import { Button } from "@/components/ui/button";
import { SelectField } from "@/components/ui/select-field";
import { useI18n } from "@/lib/i18n";

interface LanguageBarProps {
  source: string;
  target: string;
  onSourceChange: (value: string) => void;
  onTargetChange: (value: string) => void;
}

export function LanguageBar({
  source,
  target,
  onSourceChange,
  onTargetChange,
}: LanguageBarProps) {
  const { t } = useI18n();
  const swap = () => {
    if (source === "auto") {
      onSourceChange(target as LanguageTag);
      onTargetChange("en");
      return;
    }
    onSourceChange(target);
    onTargetChange(source);
  };

  return (
    <div className="border-border/60 bg-card/30 flex items-end gap-3 border-b px-5 py-3">
      <SelectField
        label={t("lang.listenIn")}
        value={source}
        onChange={(event) => onSourceChange(event.target.value)}
        className="w-44"
      >
        {SUPPORTED_LANGUAGES.map((language) => (
          <option key={language.code} value={language.code}>
            {language.label}
          </option>
        ))}
      </SelectField>

      <Button
        variant="ghost"
        size="icon"
        className="mb-0.5 size-8 shrink-0"
        onClick={swap}
        aria-label={t("lang.swap")}
        title={t("lang.swap")}
      >
        <ArrowLeftRight className="size-4 flip-rtl" />
      </Button>

      <SelectField
        label={t("lang.translateTo")}
        value={target}
        onChange={(event) => onTargetChange(event.target.value)}
        className="w-44"
      >
        {TRANSLATION_TARGETS.map((language) => (
          <option key={language.code} value={language.code}>
            {language.label}
          </option>
        ))}
      </SelectField>

      <span className="text-muted-foreground ms-auto hidden items-center gap-1.5 pb-1 text-[11px] lg:flex">
        <Sparkles className="size-3.5" aria-hidden="true" />
        {t("lang.streaming")}
      </span>
    </div>
  );
}
