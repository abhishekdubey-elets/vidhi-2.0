import type { Config } from "tailwindcss";

/** Wraps a token so Tailwind can still apply an alpha modifier to it. */
const token = (name: string) => `hsl(var(--${name}) / <alpha-value>)`;

/**
 * Tokens that already carry their own alpha channel (`--primary-muted` is
 * stored as `H S L / A` in dark mode) cannot accept `<alpha-value>`, so they are
 * referenced raw.
 */
const rawToken = (name: string) => `hsl(var(--${name}))`;

const config: Config = {
  darkMode: ["class"],
  content: [
    "./app/**/*.{ts,tsx}",
    "./components/**/*.{ts,tsx}",
    "./features/**/*.{ts,tsx}",
    "./lib/**/*.{ts,tsx}",
    "./hooks/**/*.{ts,tsx}",
    "./data/**/*.{ts,tsx}"
  ],
  theme: {
    extend: {
      colors: {
        background: token("background"),
        foreground: token("foreground"),

        surface: {
          1: token("surface-1"),
          2: token("surface-2"),
          3: token("surface-3")
        },
        overlay: token("overlay"),
        sidebar: token("sidebar"),

        "muted-foreground": token("muted-foreground"),
        "subtle-foreground": token("subtle-foreground"),

        border: token("border"),
        "border-strong": token("border-strong"),
        ring: token("ring"),

        primary: {
          DEFAULT: token("primary"),
          foreground: token("primary-foreground"),
          muted: rawToken("primary-muted")
        },
        accent: {
          DEFAULT: token("accent"),
          foreground: token("accent-foreground")
        },
        success: {
          DEFAULT: token("success"),
          foreground: token("success-foreground"),
          muted: rawToken("success-muted")
        },
        warning: {
          DEFAULT: token("warning"),
          foreground: token("warning-foreground"),
          muted: rawToken("warning-muted")
        },
        danger: {
          DEFAULT: token("danger"),
          foreground: token("danger-foreground"),
          muted: rawToken("danger-muted")
        },
        info: {
          DEFAULT: token("info"),
          foreground: token("info-foreground"),
          muted: rawToken("info-muted")
        },

        chart: {
          1: token("chart-1"),
          2: token("chart-2"),
          3: token("chart-3"),
          4: token("chart-4"),
          5: token("chart-5"),
          6: token("chart-6")
        },

        /*
         * Compatibility aliases. Pages authored against the previous token set
         * keep compiling while they are migrated screen by screen.
         */
        card: {
          DEFAULT: token("surface-1"),
          foreground: token("foreground")
        },
        muted: token("surface-3"),
        destructive: token("danger")
      },

      borderRadius: {
        sm: "calc(var(--radius) - 4px)",
        md: "calc(var(--radius) - 2px)",
        lg: "var(--radius)",
        xl: "calc(var(--radius) + 4px)",
        "2xl": "calc(var(--radius) + 10px)"
      },

      boxShadow: {
        xs: "var(--shadow-xs)",
        sm: "var(--shadow-sm)",
        md: "var(--shadow-md)",
        lg: "var(--shadow-lg)",
        xl: "var(--shadow-xl)",
        soft: "var(--shadow-md)",
        "ring-primary": "0 0 0 1px hsl(var(--primary) / 0.35), 0 0 0 4px hsl(var(--primary) / 0.12)"
      },

      fontFamily: {
        sans: ["Inter", "ui-sans-serif", "system-ui", "-apple-system", "Segoe UI", "sans-serif"],
        mono: ["JetBrains Mono", "ui-monospace", "SFMono-Regular", "Menlo", "Consolas", "monospace"]
      },

      fontSize: {
        "2xs": ["0.6875rem", { lineHeight: "1rem", letterSpacing: "0.01em" }]
      },

      spacing: {
        /* 8px-grid extensions the default scale is missing. */
        18: "4.5rem",
        88: "22rem",
        112: "28rem",
        128: "32rem"
      },

      transitionTimingFunction: {
        /* Matches the easing Linear/Vercel use for surface motion. */
        "out-expo": "cubic-bezier(0.16, 1, 0.3, 1)",
        "out-back": "cubic-bezier(0.34, 1.56, 0.64, 1)",
        smooth: "cubic-bezier(0.4, 0, 0.2, 1)"
      },

      keyframes: {
        "fade-in": {
          from: { opacity: "0" },
          to: { opacity: "1" }
        },
        "fade-up": {
          from: { opacity: "0", transform: "translateY(6px)" },
          to: { opacity: "1", transform: "translateY(0)" }
        },
        "scale-in": {
          from: { opacity: "0", transform: "scale(0.96)" },
          to: { opacity: "1", transform: "scale(1)" }
        },
        /*
         * Centred overlays need their own keyframes. An animation with
         * fill-mode `both` keeps its final `transform` after finishing, which
         * overrides Tailwind's `-translate-x-1/2 -translate-y-1/2` utilities and
         * leaves the panel's top-left corner sitting on the viewport centre.
         * Carrying the translate through the keyframes keeps it centred.
         */
        "dialog-in": {
          from: { opacity: "0", transform: "translate(-50%, -50%) scale(0.96)" },
          to: { opacity: "1", transform: "translate(-50%, -50%) scale(1)" }
        },
        /* Same, for panels pinned near the top (the command palette). */
        "dialog-in-top": {
          from: { opacity: "0", transform: "translate(-50%, 0) scale(0.98)" },
          to: { opacity: "1", transform: "translate(-50%, 0) scale(1)" }
        },
        "slide-in-right": {
          from: { transform: "translateX(100%)" },
          to: { transform: "translateX(0)" }
        },
        "slide-in-left": {
          from: { transform: "translateX(-100%)" },
          to: { transform: "translateX(0)" }
        },
        /* Indeterminate progress: a band that sweeps the track. */
        "progress-sweep": {
          "0%": { transform: "translateX(-100%) scaleX(0.4)" },
          "50%": { transform: "translateX(20%) scaleX(0.7)" },
          "100%": { transform: "translateX(160%) scaleX(0.4)" }
        },
        /* Expanding halo used on "live"/running status dots. */
        "pulse-ring": {
          "0%": { transform: "scale(0.85)", opacity: "0.7" },
          "70%": { transform: "scale(1.9)", opacity: "0" },
          "100%": { transform: "scale(1.9)", opacity: "0" }
        },
        "spin-slow": {
          to: { transform: "rotate(360deg)" }
        },
        "check-draw": {
          from: { strokeDashoffset: "24" },
          to: { strokeDashoffset: "0" }
        },
        "count-blur": {
          from: { filter: "blur(4px)", opacity: "0.4" },
          to: { filter: "blur(0)", opacity: "1" }
        }
      },

      animation: {
        "fade-in": "fade-in 0.2s ease-out both",
        "fade-up": "fade-up 0.28s cubic-bezier(0.16, 1, 0.3, 1) both",
        "scale-in": "scale-in 0.16s cubic-bezier(0.16, 1, 0.3, 1) both",
        "dialog-in": "dialog-in 0.18s cubic-bezier(0.16, 1, 0.3, 1) both",
        "dialog-in-top": "dialog-in-top 0.18s cubic-bezier(0.16, 1, 0.3, 1) both",
        "slide-in-right": "slide-in-right 0.28s cubic-bezier(0.16, 1, 0.3, 1) both",
        "slide-in-left": "slide-in-left 0.28s cubic-bezier(0.16, 1, 0.3, 1) both",
        "progress-sweep": "progress-sweep 1.4s ease-in-out infinite",
        "pulse-ring": "pulse-ring 2s cubic-bezier(0.4, 0, 0.6, 1) infinite",
        "spin-slow": "spin-slow 2.4s linear infinite",
        "check-draw": "check-draw 0.4s cubic-bezier(0.65, 0, 0.35, 1) 0.1s both",
        "count-blur": "count-blur 0.4s ease-out both"
      }
    }
  },
  plugins: [require("tailwindcss-animate")]
};

export default config;
