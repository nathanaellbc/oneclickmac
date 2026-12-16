import { describe, expect, test, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from '../../src/renderer/src/App'
import { makeFakeApi } from '../../src/renderer/src/fake'

const setup = () => {
  const api = makeFakeApi(0)
  const user = userEvent.setup()
  render(<App api={api} />)
  return { api, user }
}

describe('app shell', () => {
  test('rail moves the current step and marks earlier steps done', async () => {
    const { user } = setup()
    await user.click(screen.getByRole('button', { name: /USB stick/ }))
    expect(screen.getByRole('button', { name: /USB stick/ })).toHaveAttribute('aria-current', 'step')
    expect(screen.getByRole('button', { name: /Make room/ })).toHaveClass('done')
    expect(screen.getByRole('button', { name: /Download macOS/ })).not.toHaveClass('done')
  })
  test('window controls are app buttons, not native', async () => {
    const { api, user } = setup()
    const min = vi.spyOn(api, 'minimize'), close = vi.spyOn(api, 'close')
    await user.click(screen.getByRole('button', { name: 'Minimize' }))
    await user.click(screen.getByRole('button', { name: 'Close' }))
    expect(min).toHaveBeenCalledOnce()
    expect(close).toHaveBeenCalledOnce()
  })
  test('theme switch sets data-theme and saves it', async () => {
    const { api, user } = setup()
    const save = vi.spyOn(api, 'saveSettings')
    await waitFor(() => expect(screen.getByRole('button', { name: /Dark/ })).toBeEnabled())
    await user.click(screen.getByRole('button', { name: /Dark/ }))
    expect(document.documentElement.dataset.theme).toBe('dark')
    await waitFor(() => expect(save).toHaveBeenCalledWith(expect.objectContaining({ theme: 'dark' })))
  })
  test('the log button swaps the right panel and back', async () => {
    const { user } = setup()
    await user.click(screen.getByRole('button', { name: 'Show log' }))
    expect(screen.getByRole('heading', { name: 'Log' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Show log' }))
    expect(screen.queryByRole('heading', { name: 'Log' })).not.toBeInTheDocument()
  })
})
