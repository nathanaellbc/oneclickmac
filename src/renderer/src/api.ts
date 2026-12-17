import type { OcmApi } from '../../shared/types'
import { makeFakeApi } from './fake'

/** The real bridge from preload, or the recorded fake data with `npm run dev:fake`. */
export const api: OcmApi = import.meta.env.VITE_FAKE === '1' || !window.ocm ? makeFakeApi(300, { no1401: typeof location !== 'undefined' && location.search.includes('no1401') }) : window.ocm
