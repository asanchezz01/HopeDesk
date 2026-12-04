// Empresa ativa (multi-empresa).
//
// O técnico atende várias empresas e escolhe uma por vez: chamados, painel,
// banco de horas, relatórios, módulos e pagamentos são sempre dela. A escolha
// vira o cabeçalho `X-Company-Id` de toda requisição (ver `api/client.ts`) e
// fica salva para a próxima abertura. Cliente não escolhe nada — a API usa a
// empresa do token dele.
import { useQuery, useQueryClient } from '@tanstack/react-query'
import React, { createContext, useContext, useEffect, useLayoutEffect, useState } from 'react'

import { companiesApi, type Company } from '../api/admin'
import { setActiveCompanyId } from '../api/client'
import { readActiveCompanyId, saveActiveCompanyId } from '../storage/preferences'

import { AUTH_QUERY_KEY, useAuth } from './AuthProvider'

export const COMPANIES_QUERY_KEY = ['companies'] as const

interface CompanyContextValue {
  companies: Company[]
  /** `null` para cliente, ou para técnico sem empresa cadastrada. */
  activeCompany: Company | null
  setActiveCompany(id: number): void
  /** Falso enquanto a empresa do técnico ainda não é conhecida. */
  isReady: boolean
}

const CompanyContext = createContext<CompanyContextValue | null>(null)

export function CompanyProvider({ children }: { children: React.ReactNode }) {
  const { isTechnician } = useAuth()
  const queryClient = useQueryClient()
  const [storedId, setStoredId] = useState<number | null | undefined>(undefined)

  const companies = useQuery({
    queryKey: COMPANIES_QUERY_KEY,
    queryFn: companiesApi.list,
    enabled: isTechnician,
    staleTime: 5 * 60_000,
  })

  useEffect(() => {
    void readActiveCompanyId().then(setStoredId)
  }, [])

  const list = companies.data ?? []
  const activeCompany = isTechnician
    ? (list.find((company) => company.id === storedId) ?? list[0] ?? null)
    : null
  const activeId = activeCompany?.id ?? null

  // Layout effect: roda antes dos efeitos das telas, então nenhuma consulta
  // nova sai com a empresa anterior. As que já estão em cache (ou falharam
  // sem empresa) são descartadas e refeitas com a nova.
  useLayoutEffect(() => {
    setActiveCompanyId(activeId)
    if (activeId === null) return
    void queryClient.resetQueries({
      predicate: (query) =>
        query.queryKey[0] !== AUTH_QUERY_KEY[0] && query.queryKey[0] !== COMPANIES_QUERY_KEY[0],
    })
  }, [activeId, queryClient])

  const value: CompanyContextValue = {
    companies: list,
    activeCompany,
    setActiveCompany: (id) => {
      setStoredId(id)
      void saveActiveCompanyId(id)
    },
    isReady:
      !isTechnician || (storedId !== undefined && (companies.isSuccess || companies.isError)),
  }

  return <CompanyContext.Provider value={value}>{children}</CompanyContext.Provider>
}

export function useCompany(): CompanyContextValue {
  const context = useContext(CompanyContext)
  if (!context) throw new Error('useCompany deve ser usado dentro de CompanyProvider.')
  return context
}
