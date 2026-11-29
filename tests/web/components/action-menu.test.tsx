// @vitest-environment jsdom

import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ActionMenu } from '@/web/components/ui/action-menu'

function setup() {
  const onEdit = vi.fn()
  const onParentClick = vi.fn()
  render(
    // biome-ignore lint/a11y/useKeyWithClickEvents lint/a11y/noStaticElementInteractions: test harness
    <div onClick={onParentClick}>
      <ActionMenu
        label="Actions for Row"
        items={[
          { label: 'Edit', onSelect: onEdit },
          { label: 'Hidden', onSelect: vi.fn(), hidden: true },
          { label: 'Blocked', onSelect: vi.fn(), disabledReason: 'Not allowed here' },
        ]}
      />
    </div>,
  )
  return { onEdit, onParentClick }
}

describe('ActionMenu', () => {
  it('opens, runs the item and closes', () => {
    const { onEdit, onParentClick } = setup()
    const trigger = screen.getByRole('button', { name: 'Actions for Row' })
    expect(trigger).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(trigger)
    expect(screen.getByRole('menu')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('menuitem', { name: 'Edit' }))
    expect(onEdit).toHaveBeenCalledOnce()
    expect(screen.queryByRole('menu')).toBeNull()
    // Never leaks the click to a clickable parent row.
    expect(onParentClick).not.toHaveBeenCalled()
  })

  it('hides hidden items and disables blocked ones with their reason', () => {
    setup()
    fireEvent.click(screen.getByRole('button', { name: 'Actions for Row' }))
    expect(screen.queryByRole('menuitem', { name: /Hidden/ })).toBeNull()
    expect(screen.getByRole('menuitem', { name: /Blocked/ })).toBeDisabled()
    expect(screen.getByText('Not allowed here')).toBeInTheDocument()
  })

  it('closes on Escape', () => {
    setup()
    fireEvent.click(screen.getByRole('button', { name: 'Actions for Row' }))
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('renders nothing when every item is hidden', () => {
    const { container } = render(
      <ActionMenu label="Empty" items={[{ label: 'X', onSelect: vi.fn(), hidden: true }]} />,
    )
    expect(container).toBeEmptyDOMElement()
  })
})
