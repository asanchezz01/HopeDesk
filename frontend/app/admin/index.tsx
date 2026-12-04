import { Redirect } from 'expo-router'
import React from 'react'

/**
 * A antiga visão geral repetia, em cartões, os mesmos destinos da coluna de
 * navegação. Quem chega por um link antigo cai na primeira tela comum a técnico
 * e superusuário.
 */
export default function AdminIndex() {
  return <Redirect href="/admin/users" />
}
