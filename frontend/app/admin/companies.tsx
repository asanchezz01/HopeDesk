import React, { useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'

import type { Company } from '../../src/api/admin'
import { toMessage } from '../../src/api/to-message'
import Button from '../../src/components/Button'
import Card from '../../src/components/Card'
import ConfirmationDialog from '../../src/components/ConfirmationDialog'
import DateField from '../../src/components/DateField'
import EmptyState from '../../src/components/EmptyState'
import Input from '../../src/components/Input'
import { useToast } from '../../src/components/Toast'
import { useAuth } from '../../src/context/AuthProvider'
import { useCompany } from '../../src/context/CompanyProvider'
import { validateDecimalInput } from '../../src/domain/decimal-input'
import { formatCurrency, formatDecimal, formatIsoDate } from '../../src/domain/format'
import { useCreateCompany, useDeleteCompany, useUpdateCompany } from '../../src/hooks/useAdmin'
import AppShell from '../../src/layout/AppShell'
import { useBreakpoint } from '../../src/layout/useBreakpoint'
import { useTheme } from '../../src/theme/ThemeContext'

const EMPTY_FORM = {
  name: '',
  monthlyHoursAllowance: '16',
  activityHourlyRate: '0',
  hoursBankClosingDate: '',
}

/** Empresas atendidas e os parâmetros do contrato de cada uma. */
export default function AdminCompanies() {
  const theme = useTheme()
  const toast = useToast()
  const { isSuperuser } = useAuth()
  const { isMobile } = useBreakpoint()
  const { companies } = useCompany()

  const [editingId, setEditingId] = useState<number | null>(null)
  const [form, setForm] = useState(EMPTY_FORM)
  const [error, setError] = useState<string | null>(null)
  const [toDelete, setToDelete] = useState<Company | null>(null)

  const createCompany = useCreateCompany()
  const updateCompany = useUpdateCompany()
  const deleteCompany = useDeleteCompany()
  const saving = createCompany.isPending || updateCompany.isPending

  if (!isSuperuser) {
    return (
      <AppShell title="Empresas">
        <Card>
          <EmptyState
            title="Sem permissão"
            description="O cadastro de empresas é restrito a superusuários."
          />
        </Card>
      </AppShell>
    )
  }

  function startEdit(company: Company | null) {
    setError(null)
    setEditingId(company?.id ?? null)
    setForm(
      company
        ? {
            name: company.name,
            monthlyHoursAllowance: company.monthlyHoursAllowance,
            activityHourlyRate: company.activityHourlyRate,
            hoursBankClosingDate: company.hoursBankClosingDate,
          }
        : EMPTY_FORM
    )
  }

  async function handleSave() {
    if (saving) return
    if (!form.name.trim()) {
      setError('Informe o nome da empresa.')
      return
    }
    // "1.500" viraria 1,5 — a mesma guarda dos pagamentos.
    for (const [value, label] of [
      [form.monthlyHoursAllowance, 'a franquia mensal'],
      [form.activityHourlyRate, 'o valor da hora'],
    ] as const) {
      const check = validateDecimalInput(value, label)
      if (!check.ok) {
        setError(check.error)
        return
      }
    }

    const input = {
      name: form.name.trim(),
      monthlyHoursAllowance: form.monthlyHoursAllowance.trim(),
      activityHourlyRate: form.activityHourlyRate.trim(),
      ...(form.hoursBankClosingDate ? { hoursBankClosingDate: form.hoursBankClosingDate } : {}),
    }

    setError(null)
    try {
      if (editingId === null) {
        await createCompany.mutateAsync(input)
        toast.show('Empresa cadastrada.', 'success')
      } else {
        await updateCompany.mutateAsync({ id: editingId, input })
        toast.show('Empresa atualizada.', 'success')
      }
      startEdit(null)
    } catch (caught) {
      setError(toMessage(caught))
    }
  }

  async function handleDelete() {
    if (!toDelete) return
    try {
      await deleteCompany.mutateAsync(toDelete.id)
      toast.show('Empresa excluída.', 'success')
      if (editingId === toDelete.id) startEdit(null)
    } catch (caught) {
      toast.show(toMessage(caught), 'error')
    } finally {
      setToDelete(null)
    }
  }

  const set = (field: keyof typeof EMPTY_FORM) => (value: string) =>
    setForm((current) => ({ ...current, [field]: value }))

  return (
    <AppShell title="Empresas">
      <Card>
        <Text style={[styles.sectionTitle, { color: theme.textPrimary }]}>
          {editingId === null ? 'Nova empresa' : 'Editar empresa'}
        </Text>
        <Input
          label="Nome"
          value={form.name}
          onChangeText={set('name')}
          maxLength={120}
          disabled={saving}
        />
        <View style={[styles.fields, isMobile && styles.fieldsMobile]}>
          <View style={!isMobile ? styles.field : undefined}>
            <Input
              label="Franquia mensal (h)"
              value={form.monthlyHoursAllowance}
              onChangeText={set('monthlyHoursAllowance')}
              keyboardType="numeric"
              hint="Horas incluídas por mês. Aceita vírgula decimal."
              disabled={saving}
            />
          </View>
          <View style={!isMobile ? styles.field : undefined}>
            <Input
              label="Valor da hora (R$)"
              value={form.activityHourlyRate}
              onChangeText={set('activityHourlyRate')}
              keyboardType="numeric"
              hint="Usado no total devido do relatório de atividades."
              disabled={saving}
            />
          </View>
        </View>
        <DateField
          label="Data de fechamento"
          value={form.hoursBankClosingDate}
          onChange={set('hoursBankClosingDate')}
          hint="Define o início do ciclo semestral do banco de horas."
          disabled={saving}
        />

        {error && (
          <Text accessibilityRole="alert" style={[styles.error, { color: theme.danger }]}>
            {error}
          </Text>
        )}

        <View style={styles.actions}>
          {editingId !== null && (
            <Button title="Cancelar" variant="secondary" onPress={() => startEdit(null)} />
          )}
          <Button
            title={editingId === null ? 'Cadastrar' : 'Salvar'}
            icon={editingId === null ? 'plus' : undefined}
            onPress={() => void handleSave()}
            loading={saving}
          />
        </View>
      </Card>

      <Card>
        {companies.length === 0 ? (
          <EmptyState
            title="Nenhuma empresa"
            description="Cadastre a primeira empresa para abrir chamados."
          />
        ) : (
          companies.map((company, index) => (
            <View
              key={company.id}
              style={[styles.row, index > 0 && { borderTopWidth: 1, borderTopColor: theme.border }]}
            >
              <View style={styles.rowInfo}>
                <Text style={[styles.rowName, { color: theme.textPrimary }]}>{company.name}</Text>
                <Text style={[styles.rowMeta, { color: theme.muted }]}>
                  Franquia {formatDecimal(Number(company.monthlyHoursAllowance))} h ·{' '}
                  {formatCurrency(Number(company.activityHourlyRate))}/h · fechamento{' '}
                  {formatIsoDate(company.hoursBankClosingDate)}
                </Text>
              </View>
              <View style={styles.rowActions}>
                <Button
                  title="Editar"
                  variant="secondary"
                  icon="pen"
                  onPress={() => startEdit(company)}
                />
                <Button
                  title="Excluir"
                  variant="dangerSoft"
                  icon="trash"
                  onPress={() => setToDelete(company)}
                />
              </View>
            </View>
          ))
        )}
      </Card>

      <ConfirmationDialog
        visible={toDelete !== null}
        title={`Excluir a empresa ${toDelete?.name ?? ''}?`}
        description="A exclusão é recusada se a empresa tiver usuários, chamados, módulos ou pagamentos."
        confirmLabel="Excluir empresa"
        busy={deleteCompany.isPending}
        onCancel={() => setToDelete(null)}
        onConfirm={() => void handleDelete()}
      />
    </AppShell>
  )
}

const styles = StyleSheet.create({
  sectionTitle: { fontSize: 16, fontWeight: '700', marginBottom: 14 },
  fields: { flexDirection: 'row', gap: 16 },
  fieldsMobile: { flexDirection: 'column', gap: 0 },
  field: { flex: 1, minWidth: 0 },
  error: { fontSize: 13, fontWeight: '600', marginBottom: 10 },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    flexWrap: 'wrap',
  },
  rowInfo: { flex: 1, gap: 4, minWidth: 180 },
  rowName: { fontSize: 15, fontWeight: '600' },
  rowMeta: { fontSize: 13 },
  rowActions: { flexDirection: 'row', gap: 8 },
})
