import type { OcmApi } from '../shared/types'

declare global {
  interface Window {
    ocm: OcmApi
  }
}
