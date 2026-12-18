/**
 * OpenCode Go usage — desktop half for the Hermes desktop app.
 *
 * Plain ESM, loaded uncompiled by the app's runtime plugin loader from
 *   <hermes home>/desktop-plugins/opencode-usage/plugin.js
 *
 * Reads only this plugin's own backend namespace (ctx.rest → /api/plugins/opencode-usage/usage).
 * The API key stays server-side; the app receives percentages and reset timestamps only.
 *
 * Contributes:
 *   - a status-bar chip (rolling 5-hour percent, click opens the page)
 *   - a workspace page at /opencode-usage (route + sidebar row + ⌘K command)
 */

import {
  Button,
  Codicon,
  ErrorState,
  PALETTE_AREA,
  ROUTES_AREA,
  SIDEBAR_NAV_AREA,
  Skeleton,
  Tip,
  cn,
  host,
  openExternalLink
} from '@hermes/plugin-sdk'
import { useCallback, useEffect, useRef, useState } from 'react'
import { jsx, jsxs } from 'react/jsx-runtime'

const ID = 'opencode-usage'
const ROUTE = '/opencode-usage'
const CONSOLE_URL = 'https://opencode.ai/'
const POLL_MS = 60_000
const CLOCK_MS = 30_000

const WINDOWS = [
  { key: 'rolling', label: 'Rolling 5 hours' },
  { key: 'weekly', label: 'Weekly' },
  { key: 'monthly', label: 'Monthly' }
]

const BANNER_STYLE = {
  padding: '8px 12px',
  borderRadius: '6px',
  border: '1px solid var(--ui-stroke-secondary)',
  background: 'var(--ui-bg-tertiary)',
  color: 'var(--ui-text-secondary)',
  fontSize: '12px',
  lineHeight: 1.5
}

function toneFor(percent) {
  if (typeof percent !== 'number' || !isFinite(percent)) {
    return { bar: 'var(--ui-accent)', text: 'var(--ui-text-primary)' }
  }
  if (percent >= 90) return { bar: 'var(--ui-red)', text: 'var(--ui-red)' }
  if (percent >= 70) return { bar: 'var(--ui-orange)', text: 'var(--ui-orange)' }
  if (percent >= 50) return { bar: 'var(--ui-yellow)', text: 'var(--ui-text-primary)' }
  return { bar: 'var(--ui-accent)', text: 'var(--ui-text-primary)' }
}

function fmtPercent(value) {
  if (typeof value !== 'number' || !isFinite(value)) return '—'
  return `${Math.round(value * 10) / 10}%`
}

function fmtSpan(ms) {
  const mins = Math.max(1, Math.floor(ms / 60_000))
  if (mins < 60) return `${mins} min`
  const hours = Math.floor(mins / 60)
  const restMin = mins % 60
  if (hours < 48) return restMin ? `${hours} h ${restMin} min` : `${hours} h`
  const days = Math.floor(hours / 24)
  const restHours = hours % 24
  return restHours ? `${days} d ${restHours} h` : `${days} d`
}

function resetText(iso, now) {
  const at = Date.parse(iso)
  if (!isFinite(at)) return null
  if (at <= now) return 'resetting now'
  const when = new Date(at).toLocaleString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  })
  return `resets in ${fmtSpan(at - now)} · ${when}`
}

function clockText(iso) {
  const at = Date.parse(iso)
  if (!isFinite(at)) return ''
  return new Date(at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' })
}

function errorText(error) {
  if (!error) return 'Unknown error'
  if (typeof error === 'string') return error
  return String(error.message || error)
}

/** Poll /usage every POLL_MS while mounted; a failed refresh keeps the last good data. */
function useUsage(ctx) {
  const [state, setState] = useState({ data: null, error: null, loading: true, refreshing: false })
  const alive = useRef(true)
  const load = useCallback(
    async force => {
      if (force) setState(s => ({ ...s, refreshing: true }))
      try {
        const data = await ctx.rest(force ? '/usage?refresh=true' : '/usage')
        if (alive.current) setState({ data, error: null, loading: false, refreshing: false })
      } catch (error) {
        if (alive.current) setState(s => ({ ...s, error, loading: false, refreshing: false }))
      }
    },
    [ctx]
  )
  useEffect(() => {
    alive.current = true
    void load(false)
    const stop = ctx.setInterval(() => {
      void load(false)
    }, POLL_MS)
    return () => {
      alive.current = false
      stop()
    }
  }, [load])
  return { ...state, refresh: () => load(true) }
}

/** A ticking clock so the "resets in …" lines stay honest without refetching. */
function useNow(ctx) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => ctx.setInterval(() => setNow(Date.now()), CLOCK_MS), [ctx])
  return now
}

function Meter({ percent }) {
  const value = Math.max(0, Math.min(100, typeof percent === 'number' && isFinite(percent) ? percent : 0))
  const tone = toneFor(percent)
  return jsx('div', {
    role: 'progressbar',
    'aria-valuemin': 0,
    'aria-valuemax': 100,
    'aria-valuenow': Math.round(value),
    style: {
      height: '8px',
      width: '100%',
      borderRadius: '999px',
      overflow: 'hidden',
      background: 'var(--ui-bg-tertiary)'
    },
    children: jsx('div', {
      style: {
        width: `${value}%`,
        height: '100%',
        borderRadius: '999px',
        background: tone.bar,
        transition: 'width 250ms ease'
      }
    })
  })
}

function WindowCard({ label, win, now }) {
  const percent = win && typeof win.percent === 'number' ? win.percent : null
  const tone = toneFor(percent)
  const resets = win && win.resetsAt ? resetText(win.resetsAt, now) : null
  return jsxs('section', {
    style: {
      display: 'flex',
      flexDirection: 'column',
      gap: '10px',
      minWidth: 0,
      padding: '16px',
      borderRadius: '8px',
      border: '1px solid var(--ui-stroke-secondary)',
      background: 'var(--ui-bg-secondary)'
    },
    children: [
      jsx('div', {
        style: {
          fontSize: '12px',
          letterSpacing: '0.02em',
          textTransform: 'uppercase',
          color: 'var(--ui-text-tertiary)'
        },
        children: label
      }),
      jsxs('div', {
        style: { display: 'flex', alignItems: 'baseline', gap: '6px' },
        children: [
          jsx('span', {
            style: {
              fontSize: '30px',
              lineHeight: 1,
              fontWeight: 600,
              fontVariantNumeric: 'tabular-nums',
              color: tone.text
            },
            children: fmtPercent(percent)
          }),
          jsx('span', {
            style: { fontSize: '12px', color: 'var(--ui-text-tertiary)' },
            children: 'of limit used'
          })
        ]
      }),
      jsx(Meter, { percent }),
      jsx('div', {
        style: { fontSize: '12px', color: 'var(--ui-text-tertiary)', minHeight: '16px' },
        children: resets || 'reset time unknown'
      })
    ]
  })
}

function UsagePage({ ctx }) {
  const usage = useUsage(ctx)
  const now = useNow(ctx)
  const data = usage.data
  const windows = (data && data.usage) || {}

  const header = jsxs('div', {
    style: { display: 'flex', flexWrap: 'wrap', alignItems: 'flex-start', gap: '12px' },
    children: [
      jsxs('div', {
        style: { flex: '1 1 240px', minWidth: 0 },
        children: [
          jsx('h1', {
            style: { margin: 0, fontSize: '18px', fontWeight: 600 },
            children: 'OpenCode Go usage'
          }),
          jsx('p', {
            style: { margin: '4px 0 0', fontSize: '13px', color: 'var(--ui-text-secondary)' },
            children: data
              ? `Plan usage windows reported by opencode.ai · fetched ${clockText(data.fetchedAt)}`
              : 'Plan usage windows reported by opencode.ai'
          })
        ]
      }),
      jsxs('div', {
        style: { display: 'flex', gap: '8px' },
        children: [
          jsx(Button, {
            variant: 'outline',
            size: 'sm',
            disabled: usage.refreshing,
            onClick: () => {
              void usage.refresh()
            },
            children: jsxs('span', {
              style: { display: 'inline-flex', alignItems: 'center', gap: '6px' },
              children: [
                jsx(Codicon, {
                  name: usage.refreshing ? 'loading' : 'refresh',
                  spinning: usage.refreshing,
                  size: 14
                }),
                'Refresh'
              ]
            })
          }),
          jsx(Button, {
            variant: 'ghost',
            size: 'sm',
            onClick: () => openExternalLink(CONSOLE_URL),
            children: jsxs('span', {
              style: { display: 'inline-flex', alignItems: 'center', gap: '6px' },
              children: [jsx(Codicon, { name: 'link-external', size: 14 }), 'opencode.ai']
            })
          })
        ]
      })
    ]
  })

  let body
  if (usage.loading && !data) {
    body = jsx('div', {
      style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px' },
      children: WINDOWS.map(w => jsx(Skeleton, { style: { height: '132px', borderRadius: '8px' } }, w.key))
    })
  } else if (usage.error && !data) {
    body = jsx(ErrorState, {
      title: 'Could not load OpenCode usage',
      description: errorText(usage.error),
      children: jsx(Button, {
        variant: 'outline',
        size: 'sm',
        onClick: () => {
          void usage.refresh()
        },
        children: 'Retry'
      })
    })
  } else {
    body = jsxs('div', {
      style: { display: 'flex', flexDirection: 'column', gap: '12px' },
      children: [
        usage.error
          ? jsx('div', { style: BANNER_STYLE, role: 'alert', children: `Last refresh failed: ${errorText(usage.error)}` })
          : null,
        jsx('div', {
          style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px' },
          children: WINDOWS.map(w =>
            jsx(WindowCard, { label: w.label, win: windows[w.key], now }, w.key)
          )
        }),
        jsx('p', {
          style: { margin: 0, fontSize: '12px', lineHeight: 1.5, color: 'var(--ui-text-tertiary)' },
          children:
            'Percentages are the included-usage windows of the OpenCode Go plan (rolling 5 hours, weekly, monthly). ' +
            'This page and the status-bar chip refresh every 60 seconds while they are mounted; Refresh asks opencode.ai right away.'
        })
      ]
    })
  }

  return jsx('main', {
    style: { height: '100%', overflowY: 'auto', boxSizing: 'border-box', padding: '20px' },
    children: jsxs('div', {
      style: { display: 'flex', flexDirection: 'column', gap: '16px', maxWidth: '920px' },
      children: [header, body]
    })
  })
}

function UsageChip({ ctx }) {
  const usage = useUsage(ctx)
  const now = useNow(ctx)
  const data = usage.data
  const windows = (data && data.usage) || {}
  const rolling = windows.rolling && typeof windows.rolling.percent === 'number' ? windows.rolling.percent : null
  const known = WINDOWS.map(w =>
    windows[w.key] && typeof windows[w.key].percent === 'number' ? windows[w.key].percent : null
  ).filter(v => v !== null)
  const worst = known.length ? Math.max(...known) : null
  const tone = toneFor(worst)

  let text
  if (rolling !== null) text = `OpenCode 5h ${fmtPercent(rolling)}`
  else if (usage.error) text = 'OpenCode —'
  else text = 'OpenCode …'

  const lines = WINDOWS.map(w => {
    const win = windows[w.key]
    if (!win) return null
    const reset = win.resetsAt ? resetText(win.resetsAt, now) : null
    return `${w.label}: ${fmtPercent(win.percent)}${reset ? ` · ${reset}` : ''}`
  }).filter(Boolean)

  const tipLabel = lines.length
    ? jsx('div', {
        style: { display: 'flex', flexDirection: 'column', gap: '2px' },
        children: lines.map((line, i) => jsx('span', { children: line }, i))
      })
    : usage.error
      ? `OpenCode usage unavailable: ${errorText(usage.error)}`
      : 'Loading OpenCode usage…'

  return jsx(Tip, {
    label: tipLabel,
    children: jsx('button', {
      type: 'button',
      'aria-label': 'OpenCode Go usage',
      onClick: () => host.navigate(ROUTE),
      className: cn(
        'inline-flex h-full items-center gap-1 px-1.5 text-[0.6875rem] transition-colors',
        'text-(--ui-text-tertiary) hover:bg-(--chrome-action-hover) hover:text-foreground'
      ),
      children: jsxs('span', {
        style: { display: 'inline-flex', alignItems: 'center', gap: '5px' },
        children: [
          jsx('span', {
            style: {
              width: '6px',
              height: '6px',
              borderRadius: '999px',
              background: tone.bar,
              display: 'inline-block',
              flexShrink: 0
            }
          }),
          text
        ]
      })
    })
  })
}

export default {
  id: ID,
  name: 'OpenCode Usage',
  description: 'OpenCode Go plan usage windows (5 hours / weekly / monthly) in the status bar and a usage page.',
  register(ctx) {
    ctx.registerMany([
      {
        id: 'page',
        area: ROUTES_AREA,
        data: { path: ROUTE },
        render: () => jsx(UsagePage, { ctx })
      },
      {
        id: 'nav',
        area: SIDEBAR_NAV_AREA,
        data: { path: ROUTE, label: 'OpenCode Usage', codicon: 'graph' }
      },
      {
        id: 'open',
        area: PALETTE_AREA,
        data: {
          id: `${ID}.open`,
          label: 'OpenCode: open usage dashboard',
          keywords: ['opencode', 'usage', 'quota', 'limits', 'go', 'zen'],
          run: () => host.navigate(ROUTE)
        }
      },
      {
        id: 'chip',
        area: 'statusBar.right',
        order: 135,
        render: () => jsx(UsageChip, { ctx })
      }
    ])
  }
}
