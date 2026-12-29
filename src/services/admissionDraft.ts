import type { AdmissionPolicyInput } from './admissionPlans'
import type { NewBadgePermitRule } from './badgeAuthorization'

export interface AdmissionDraft {
  mode: AdmissionPolicyInput['mode']
  minutes: number
  planId: string
  note: string
}

export function createAdmissionDraft(canUseScheme: boolean): AdmissionDraft {
  return { mode: canUseScheme ? 'scheme' : 'temporary', minutes: 5, planId: '', note: '' }
}

export const defaultAdmissionZones = ['围界区'] as const

export function admissionDraftRule(draft: AdmissionDraft): NewBadgePermitRule {
  return { scheme: 'temporary', hours: draft.minutes / 60 }
}

export function admissionDraftPolicy(draft: AdmissionDraft): AdmissionPolicyInput {
  if (draft.mode === 'temporary') return { mode: 'temporary' }
  const [planId, versionId] = draft.planId.split(':')
  return { mode: 'scheme', planId, versionId }
}
