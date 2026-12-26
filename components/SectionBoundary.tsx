'use client'

import { Component, type ReactNode } from 'react'
import ErrorScreen from './ErrorScreen'

// Around each portal section: if one breaks, the menu and every other section keep working.
export default class SectionBoundary extends Component<{ children: ReactNode }, { error: unknown; failed: boolean }> {
  state = { error: null as unknown, failed: false }
  static getDerivedStateFromError(error: unknown) { return { error, failed: true } }
  render() {
    if (!this.state.failed) return this.props.children
    return <ErrorScreen compact error={this.state.error} onRetry={() => this.setState({ error: null, failed: false })} />
  }
}
