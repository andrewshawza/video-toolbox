import { useEffect, useState } from "react";
import { formatTime, parseTime } from "../lib/timecode";

interface Props {
  value: number | null;
  onChange: (seconds: number) => void;
  max?: number;
  label: string;
  placeholder?: string;
}

/** Timecode text box. Commits on Enter or blur; reverts when invalid. */
export function TimeField({ value, onChange, max, label, placeholder = "--:--:--.---" }: Props) {
  const [text, setText] = useState(value === null ? "" : formatTime(value));
  const [focused, setFocused] = useState(false);
  const [invalid, setInvalid] = useState(false);

  useEffect(() => {
    if (!focused) setText(value === null ? "" : formatTime(value));
  }, [value, focused]);

  const commit = () => {
    if (text.trim() === "") {
      setText(value === null ? "" : formatTime(value));
      setInvalid(false);
      return;
    }
    const t = parseTime(text);
    if (t === null || (max !== undefined && t > max)) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    onChange(t);
    setText(formatTime(t));
  };

  return (
    <input
      aria-label={label}
      className={`timefield${invalid ? " invalid" : ""}`}
      value={text}
      placeholder={placeholder}
      spellCheck={false}
      onFocus={() => setFocused(true)}
      onBlur={() => {
        setFocused(false);
        commit();
      }}
      onChange={(e) => {
        setText(e.target.value);
        setInvalid(false);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
        if (e.key === "Escape") {
          setText(value === null ? "" : formatTime(value));
          setInvalid(false);
          (e.target as HTMLInputElement).blur();
        }
        e.stopPropagation();
      }}
    />
  );
}
