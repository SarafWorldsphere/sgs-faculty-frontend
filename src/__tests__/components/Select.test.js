/**
 * The shared dropdown.
 *
 * These cover what the native <select> used to give us for free and what we
 * now have to provide ourselves: keyboard operation, the roles a screen
 * reader needs, and selection by mouse. The filter and the group headings are
 * the new behaviour, so they are checked too.
 */

import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import Select from '@/components/ui/Select'

const CHAPTERS = [
  'Geographical Diversity of India',
  'Understanding the Weather',
  'Climates of India',
  'New Beginnings: Cities and States',
  'The Rise of Empires',
  'The Age of Reorganisation',
  'How the Land Becomes Sacred?',
  'From the Rulers to the Ruled: Types of Governments',
  'From Barter to Money',
]

function setup(props = {}) {
  const onChange = jest.fn()
  render(<Select value="" onChange={onChange} options={['Alpha', 'Beta', 'Gamma']} placeholder="Pick one" aria-label="Test" {...props} />)
  return { onChange, trigger: screen.getByRole('combobox', { name: props['aria-label'] || 'Test' }) }
}

describe('Select', () => {
  test('SEL-1: shows the placeholder until something is chosen', () => {
    setup()
    expect(screen.getByRole('combobox', { name: 'Test' })).toHaveTextContent('Pick one')
  })

  test('SEL-2: shows the label of the current value, not the raw value', () => {
    render(
      <Select
        value="7a"
        onChange={() => {}}
        aria-label="Class"
        options={[{ value: '7a', label: '7th Grade – A' }]}
      />
    )
    expect(screen.getByRole('combobox', { name: 'Class' })).toHaveTextContent('7th Grade – A')
  })

  test('SEL-3: the list is closed until the trigger is used', async () => {
    setup()
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('combobox', { name: 'Test' }))
    expect(screen.getByRole('listbox')).toBeInTheDocument()
  })

  test('SEL-4: clicking an option reports its value and closes the list', async () => {
    const { onChange, trigger } = setup()
    await userEvent.click(trigger)
    await userEvent.click(screen.getByRole('option', { name: 'Beta' }))
    expect(onChange).toHaveBeenCalledWith('Beta')
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
  })

  test('SEL-5: opens and selects with the keyboard alone', async () => {
    const { onChange, trigger } = setup()
    trigger.focus()
    await userEvent.keyboard('{ArrowDown}')
    expect(screen.getByRole('listbox')).toBeInTheDocument()
    await userEvent.keyboard('{ArrowDown}{Enter}')
    expect(onChange).toHaveBeenCalledWith('Beta')
  })

  test('SEL-6: Escape closes without choosing, and focus comes back', async () => {
    const { onChange, trigger } = setup()
    await userEvent.click(trigger)
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
    expect(onChange).not.toHaveBeenCalled()
    expect(trigger).toHaveFocus()
  })

  test('SEL-7: announces expansion and which option is current', async () => {
    const { trigger } = setup({ value: 'Beta' })
    expect(trigger).toHaveAttribute('aria-expanded', 'false')
    await userEvent.click(trigger)
    expect(trigger).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('option', { name: 'Beta' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('option', { name: 'Alpha' })).toHaveAttribute('aria-selected', 'false')
  })

  test('SEL-8: a long list gets a filter, a short one does not', async () => {
    const { trigger } = setup()
    await userEvent.click(trigger)
    expect(screen.queryByLabelText('Filter options')).not.toBeInTheDocument()
    await userEvent.keyboard('{Escape}')

    render(<Select value="" onChange={() => {}} options={CHAPTERS} aria-label="Chapter" placeholder="Pick" />)
    await userEvent.click(screen.getByRole('combobox', { name: 'Chapter' }))
    expect(screen.getByLabelText('Filter options')).toBeInTheDocument()
  })

  test('SEL-9: the filter narrows the list and Enter takes the match', async () => {
    const onChange = jest.fn()
    render(<Select value="" onChange={onChange} options={CHAPTERS} aria-label="Chapter" placeholder="Pick" />)
    await userEvent.click(screen.getByRole('combobox', { name: 'Chapter' }))
    await userEvent.type(screen.getByLabelText('Filter options'), 'barter')
    expect(screen.getAllByRole('option')).toHaveLength(1)
    await userEvent.keyboard('{Enter}')
    expect(onChange).toHaveBeenCalledWith('From Barter to Money')
  })

  test('SEL-10: a filter matching nothing says so rather than showing an empty box', async () => {
    render(<Select value="" onChange={() => {}} options={CHAPTERS} aria-label="Chapter" placeholder="Pick" />)
    await userEvent.click(screen.getByRole('combobox', { name: 'Chapter' }))
    await userEvent.type(screen.getByLabelText('Filter options'), 'zzzz')
    expect(screen.queryAllByRole('option')).toHaveLength(0)
    expect(screen.getByText('No matches')).toBeInTheDocument()
  })

  test('SEL-11: grouped options keep their headings', async () => {
    render(
      <Select
        value="7a"
        onChange={() => {}}
        aria-label="Class"
        options={[
          { value: '7a', label: '7th Grade – A', group: 'Your class' },
          { value: '8b', label: '8th Grade – B', group: 'Also teaching' },
        ]}
      />
    )
    await userEvent.click(screen.getByRole('combobox', { name: 'Class' }))
    const list = screen.getByRole('listbox')
    expect(within(list).getByText('Your class')).toBeInTheDocument()
    expect(within(list).getByText('Also teaching')).toBeInTheDocument()
  })

  test('SEL-12: a disabled control does not open', async () => {
    const { trigger } = setup({ disabled: true })
    await userEvent.click(trigger)
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
  })

  test('SEL-13: getId and getLabel are honoured for object options', async () => {
    const onChange = jest.fn()
    render(
      <Select
        value=""
        onChange={onChange}
        aria-label="Subject"
        placeholder="Pick"
        options={[{ subject_id: 12, subject_name: 'Social Science' }]}
        getId={(s) => s.subject_id}
        getLabel={(s) => s.subject_name}
      />
    )
    await userEvent.click(screen.getByRole('combobox', { name: 'Subject' }))
    await userEvent.click(screen.getByRole('option', { name: 'Social Science' }))
    expect(onChange).toHaveBeenCalledWith('12')
  })

  test('SEL-14: a disabled option cannot be chosen', async () => {
    const onChange = jest.fn()
    render(
      <Select
        value=""
        onChange={onChange}
        aria-label="Exam"
        placeholder="Pick"
        options={[
          { value: 'a', label: 'Open' },
          { value: 'b', label: 'Locked', disabled: true },
        ]}
      />
    )
    await userEvent.click(screen.getByRole('combobox', { name: 'Exam' }))
    await userEvent.click(screen.getByRole('option', { name: 'Locked' }))
    expect(onChange).not.toHaveBeenCalled()
  })
})
