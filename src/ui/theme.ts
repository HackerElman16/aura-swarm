import chalk, { type ChalkInstance } from 'chalk';
import type { ThemeName } from '../config/schema.js';

/**
 * Colour themes for the TUI. Each theme maps semantic roles to chalk
 * painters so components never hard-code colours. Ink renders chalk-styled
 * strings, so painters are plain string->string functions.
 */

export type Painter = (s: string) => string;

export interface Theme {
  name: ThemeName;
  title: Painter;
  subtitle: Painter;
  accent: Painter;
  muted: Painter;
  success: Painter;
  warning: Painter;
  danger: Painter;
  info: Painter;
  selected: Painter;
  border: Painter;
  // status roles
  active: Painter;
  idle: Painter;
  error: Painter;
  terminated: Painter;
  leader: Painter;
}

function hex(instance: ChalkInstance, color: string): Painter {
  return (s: string) => instance.hex(color)(s);
}

const dark: Theme = {
  name: 'dark',
  title: (s) => chalk.bold.white(s),
  subtitle: (s) => chalk.gray(s),
  accent: (s) => chalk.cyan(s),
  muted: (s) => chalk.dim(s),
  success: (s) => chalk.green(s),
  warning: (s) => chalk.yellow(s),
  danger: (s) => chalk.red(s),
  info: (s) => chalk.blue(s),
  selected: (s) => chalk.inverse(s),
  border: (s) => chalk.gray(s),
  active: (s) => chalk.green(s),
  idle: (s) => chalk.yellow(s),
  error: (s) => chalk.red(s),
  terminated: (s) => chalk.dim(s),
  leader: (s) => chalk.cyan.bold(s),
};

const light: Theme = {
  ...dark,
  name: 'light',
  title: (s) => chalk.bold.black(s),
  subtitle: (s) => chalk.blackBright(s),
  muted: (s) => chalk.blackBright(s),
  accent: (s) => chalk.blue(s),
};

const catppuccin: Theme = {
  ...dark,
  name: 'catppuccin',
  title: hex(chalk, '#cdd6f4'),
  subtitle: hex(chalk, '#a6adc8'),
  accent: hex(chalk, '#89b4fa'),
  muted: hex(chalk, '#6c7086'),
  success: hex(chalk, '#a6e3a1'),
  warning: hex(chalk, '#f9e2af'),
  danger: hex(chalk, '#f38ba8'),
  info: hex(chalk, '#89dceb'),
  active: hex(chalk, '#a6e3a1'),
  idle: hex(chalk, '#f9e2af'),
  error: hex(chalk, '#f38ba8'),
  leader: hex(chalk, '#cba6f7'),
};

const nord: Theme = {
  ...dark,
  name: 'nord',
  title: hex(chalk, '#eceff4'),
  subtitle: hex(chalk, '#d8dee9'),
  accent: hex(chalk, '#88c0d0'),
  muted: hex(chalk, '#4c566a'),
  success: hex(chalk, '#a3be8c'),
  warning: hex(chalk, '#ebcb8b'),
  danger: hex(chalk, '#bf616a'),
  info: hex(chalk, '#81a1c1'),
  active: hex(chalk, '#a3be8c'),
  idle: hex(chalk, '#ebcb8b'),
  error: hex(chalk, '#bf616a'),
  leader: hex(chalk, '#b48ead'),
};

const THEMES: Record<ThemeName, Theme> = { dark, light, catppuccin, nord };

export function getTheme(name: ThemeName): Theme {
  return THEMES[name] ?? dark;
}

/** Hex colour values for Ink <Text color> props that need raw strings. */
export interface ThemeColors {
  accent: string;
  success: string;
  warning: string;
  danger: string;
  muted: string;
}

export const THEME_COLORS: Record<ThemeName, ThemeColors> = {
  dark: { accent: 'cyan', success: 'green', warning: 'yellow', danger: 'red', muted: 'gray' },
  light: { accent: 'blue', success: 'green', warning: 'yellow', danger: 'red', muted: 'blackBright' },
  catppuccin: {
    accent: '#89b4fa',
    success: '#a6e3a1',
    warning: '#f9e2af',
    danger: '#f38ba8',
    muted: '#6c7086',
  },
  nord: {
    accent: '#88c0d0',
    success: '#a3be8c',
    warning: '#ebcb8b',
    danger: '#bf616a',
    muted: '#4c566a',
  },
};

export function themeColors(name: ThemeName): ThemeColors {
  return THEME_COLORS[name] ?? THEME_COLORS.dark;
}
