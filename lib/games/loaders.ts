'use client'
import type { ComponentType } from 'react'
import type { WlylGameProps } from './core'

// One line per game. Each game's code (and CSS) is its own chunk, downloaded only when that game is opened.
export const GAME_LOADERS: Record<string, () => Promise<{ default: ComponentType<WlylGameProps> }>> = {
  'flip-pairs': () => import('./flip-pairs'),
  echo: () => import('./echo'),
  glimpse: () => import('./glimpse'),
  'number-recall': () => import('./number-recall'),
  'odd-shade': () => import('./odd-shade'),
}
