/**
 * The shared date field.
 *
 * The parsing tests matter more than the calendar ones. A native date input
 * reads 03/04/2026 by the browser's locale; this field reads it one way on
 * every machine, and these cases are what pin that down.
 */

import { useState } from 'react'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import DateField, { formatDisplay, monthGrid, parseISO, parseTyped, todayISO } from '@/components/ui/DateField'

/** A real parent: the field is controlled, so what it shows follows what it reported. */
function Controlled({ initial = '', ...props }) {
  const [value, setValue] = useState(initial)
  return <DateField value={value} onChange={setValue} {...props} />
}

describe('date parsing', () => {
  test('DF-1: ISO in, dd/mm/yyyy out', () => {
    expect(formatDisplay('2026-04-03')).toBe('03/04/2026')
    expect(formatDisplay('')).toBe('')
    expect(formatDisplay('rubbish')).toBe('')
  })

  test('DF-2: a typed date is always read day first', () => {
    // The field says dd/mm/yyyy on it. 03/04 is 3 April, on every machine,
    // whatever the browser's locale would have done.
    expect(parseTyped('03/04/2026')).toBe('2026-04-03')
    expect(parseTyped('3/4/2026')).toBe('2026-04-03')
    expect(parseTyped('03-04-2026')).toBe('2026-04-03')
    expect(parseTyped('03.04.2026')).toBe('2026-04-03')
  })

  test('DF-3: a two-digit year is expanded once typing is finished', () => {
    expect(parseTyped('03/04/26')).toBe('2026-04-03')
    expect(parseTyped('03/04/99')).toBe('1999-04-03')
  })

  test('DF-3b: a two-digit year is NOT taken mid-typing', () => {
    // "20/11/2026" passes through "20/11/20". Read as a short year that is
    // 2020 — six years from what is being typed, and it would look right.
    expect(parseTyped('20/11/20', { allowShortYear: false })).toBe('')
    expect(parseTyped('20/11/2026', { allowShortYear: false })).toBe('2026-11-20')
  })

  test('DF-3c: a short year typed and then left is taken', async () => {
    render(<Controlled aria-label="Date" />)
    const input = screen.getByLabelText('Date')
    await userEvent.type(input, '3/4/26')
    await userEvent.tab()
    expect(input).toHaveValue('03/04/2026')
  })

  test('DF-4: half-typed and impossible dates are not dates', () => {
    for (const text of ['', '03', '03/', '03/04', '32/01/2026', '01/13/2026', 'abc']) {
      expect(parseTyped(text)).toBe('')
    }
  })

  test('DF-5: 29 February is accepted in a leap year and refused otherwise', () => {
    expect(parseTyped('29/02/2024')).toBe('2024-02-29')
    expect(parseTyped('29/02/2026')).toBe('')
    expect(parseISO('2026-02-29')).toBeNull()
  })

  test('DF-6: today is local, not UTC', () => {
    const now = new Date()
    const expected = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
    expect(todayISO()).toBe(expected)
  })

  test('DF-7: a month grid is whole weeks starting Sunday', () => {
    const grid = monthGrid(2026, 11)
    expect(grid.length % 7).toBe(0)
    // 1 November 2026 is a Sunday, so it is the first cell with no padding.
    expect(grid[0]).toBe('2026-11-01')
    expect(grid.filter(Boolean)).toHaveLength(30)
  })
})

describe('DateField', () => {
  test('DF-8: shows the value as dd/mm/yyyy, and the placeholder when empty', () => {
    const { rerender } = render(<DateField value="" onChange={() => {}} aria-label="Due date" />)
    expect(screen.getByLabelText('Due date')).toHaveValue('')
    expect(screen.getByLabelText('Due date')).toHaveAttribute('placeholder', 'dd/mm/yyyy')
    rerender(<DateField value="2026-04-03" onChange={() => {}} aria-label="Due date" />)
    expect(screen.getByLabelText('Due date')).toHaveValue('03/04/2026')
  })

  test('DF-9: typing a full date reports ISO', async () => {
    const onChange = jest.fn()
    render(<DateField value="" onChange={onChange} aria-label="Due date" />)
    await userEvent.type(screen.getByLabelText('Due date'), '03/04/2026')
    expect(onChange).toHaveBeenLastCalledWith('2026-04-03')
  })

  test('DF-10: a half-typed date reports nothing', async () => {
    const onChange = jest.fn()
    render(<DateField value="" onChange={onChange} aria-label="Due date" />)
    await userEvent.type(screen.getByLabelText('Due date'), '03/0')
    expect(onChange).not.toHaveBeenCalled()
  })

  test('DF-11: clearing the box clears the value', async () => {
    const onChange = jest.fn()
    render(<DateField value="2026-04-03" onChange={onChange} aria-label="Due date" />)
    await userEvent.clear(screen.getByLabelText('Due date'))
    expect(onChange).toHaveBeenCalledWith('')
  })

  test('DF-12: the calendar opens and closes', async () => {
    render(<DateField value="2026-11-30" onChange={() => {}} aria-label="Date" />)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    await userEvent.click(screen.getByLabelText('Open the calendar'))
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(screen.getByText('November 2026')).toBeInTheDocument()
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  test('DF-13: clicking a day reports it and closes', async () => {
    const onChange = jest.fn()
    render(<DateField value="2026-11-30" onChange={onChange} aria-label="Date" />)
    await userEvent.click(screen.getByLabelText('Open the calendar'))
    await userEvent.click(screen.getByRole('gridcell', { name: '12 November 2026' }))
    expect(onChange).toHaveBeenCalledWith('2026-11-12')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  test('DF-14: a date after max cannot be typed or clicked', async () => {
    render(<Controlled initial="2026-11-10" max="2026-11-15" aria-label="Date" />)
    const input = screen.getByLabelText('Date')
    await userEvent.clear(input)
    await userEvent.type(input, '20/11/2026')
    // Typing it is allowed — stopping mid-keystroke would be hostile — but it
    // is never reported, so the field still holds the last valid date.
    await userEvent.tab()
    expect(input).toHaveValue('')

    await userEvent.click(screen.getByLabelText('Open the calendar'))
    const blocked = screen.getByRole('gridcell', { name: '20 November 2026' })
    expect(blocked).toBeDisabled()
  })

  test('DF-15: a holiday is shown but cannot be chosen', async () => {
    const onChange = jest.fn()
    render(<DateField value="2026-11-30" onChange={onChange} holidays={['2026-11-12']} aria-label="Date" />)
    await userEvent.click(screen.getByLabelText('Open the calendar'))
    const holiday = screen.getByRole('gridcell', { name: '12 November 2026' })
    expect(holiday).toBeDisabled()
    expect(holiday).toHaveAttribute('title', 'School holiday')
  })

  test('DF-16: arrow keys move a day and Enter takes it', async () => {
    const onChange = jest.fn()
    render(<DateField value="2026-11-30" onChange={onChange} aria-label="Date" />)
    await userEvent.click(screen.getByLabelText('Open the calendar'))
    screen.getByLabelText('Date').focus()
    await userEvent.keyboard('{ArrowLeft}{Enter}')
    expect(onChange).toHaveBeenCalledWith('2026-11-29')
  })

  test('DF-17: months can be stepped through', async () => {
    render(<DateField value="2026-11-30" onChange={() => {}} aria-label="Date" />)
    await userEvent.click(screen.getByLabelText('Open the calendar'))
    await userEvent.click(screen.getByLabelText('Next month'))
    expect(screen.getByText('December 2026')).toBeInTheDocument()
    await userEvent.click(screen.getByLabelText('Previous month'))
    await userEvent.click(screen.getByLabelText('Previous month'))
    expect(screen.getByText('October 2026')).toBeInTheDocument()
  })

  test('DF-18: a typo is dropped on blur rather than left looking accepted', async () => {
    render(<Controlled initial="2026-04-03" aria-label="Date" />)
    const input = screen.getByLabelText('Date')
    expect(input).toHaveValue('03/04/2026')
    await userEvent.type(input, '99')
    expect(input).toHaveValue('03/04/202699')
    await userEvent.tab()
    // Back to the stored date: a typo must not sit there looking accepted.
    expect(input).toHaveValue('03/04/2026')
  })

  test('DF-19: a disabled field does not open', async () => {
    render(<DateField value="" onChange={() => {}} disabled aria-label="Date" />)
    await userEvent.click(screen.getByLabelText('Open the calendar'))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
})

describe('the API contract', () => {
  test('DF-20: what it reports is the same ISO string the native input gave', async () => {
    const onChange = jest.fn()
    render(<DateField value="" onChange={onChange} aria-label="Date" />)
    await userEvent.type(screen.getByLabelText('Date'), '03/04/2026')
    // Not a Date, not dd/mm/yyyy, not an ISO datetime — the plain yyyy-mm-dd
    // string that due_date / assessment_date / dateOfCommencement expect.
    const reported = onChange.mock.calls.at(-1)[0]
    expect(reported).toBe('2026-04-03')
    expect(typeof reported).toBe('string')
    expect(reported).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })

  test('DF-21: a value from the API round-trips unchanged if untouched', () => {
    const onChange = jest.fn()
    render(<DateField value="2026-04-03" onChange={onChange} aria-label="Date" />)
    expect(screen.getByLabelText('Date')).toHaveValue('03/04/2026')
    expect(onChange).not.toHaveBeenCalled()
  })

  test('DF-22: a field that cannot be empty offers no Clear, and emptying the box does not clear it', async () => {
    const onChange = jest.fn()
    render(<DateField value="2026-04-03" onChange={onChange} clearable={false} aria-label="Date" />)
    await userEvent.clear(screen.getByLabelText('Date'))
    expect(onChange).not.toHaveBeenCalledWith('')

    await userEvent.click(screen.getByLabelText('Open the calendar'))
    expect(screen.queryByText('Clear')).not.toBeInTheDocument()
  })

  test('DF-23: a clearable field still clears to the empty string, as the native input did', async () => {
    const onChange = jest.fn()
    render(<DateField value="2026-04-03" onChange={onChange} aria-label="Date" />)
    await userEvent.clear(screen.getByLabelText('Date'))
    expect(onChange).toHaveBeenCalledWith('')
  })
})
