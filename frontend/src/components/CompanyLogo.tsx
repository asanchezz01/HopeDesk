import { useEffect, useState, createElement } from 'react'
import {
  Platform,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native'

import { useTheme } from '../theme/ThemeContext'
import { Radius } from '../theme/tokens'

interface CompanyLogoProps {
  /** URL da logo (ex.: o endpoint público). Vazio/`null` → marca padrão "HD". */
  src?: string | null
  /** Diâmetro do monograma e altura máxima da imagem, em pontos. */
  size: number
  /** Largura reservada para logos horizontais. Sem valor, mantém a área quadrada. */
  imageWidth?: number
  /**
   * `logo`: imagem quando houver, senão a marca.
   * `initials`: sempre a marca "HD" (não tenta carregar imagem).
   */
  variant?: 'logo' | 'initials'
  style?: StyleProp<ViewStyle>
  /**
   * Nome da marca ao lado do monograma. Só aparece quando NÃO há imagem: a logo
   * já traz o nome desenhado, e repeti-lo em texto ao lado é ruído.
   */
  title?: string
  titleStyle?: StyleProp<TextStyle>
  /** Onde a imagem encosta dentro da caixa. `left` quando há texto alinhado embaixo. */
  align?: 'left' | 'center'
}

/**
 * Marca Hope Desk: exibe a logo da empresa quando existe e cai para o monograma
 * "HD" — antes do login (tela de login), no cabeçalho e na prévia do upload.
 *
 * Em web a logo usa o elemento HTML de imagem. Como a operação é web-only,
 * no nativo só a marca aparece.
 */
export default function CompanyLogo({
  src,
  size,
  imageWidth = size,
  variant = 'logo',
  style,
  title,
  titleStyle,
  align = 'center',
}: CompanyLogoProps) {
  const theme = useTheme()
  const [failed, setFailed] = useState(false)

  // Trocou de src: refaz o carregamento do zero (evita exibir a image antiga
  // por um instante após a substituição/remoção da logo).
  useEffect(() => {
    setFailed(false)
  }, [src])

  const canShowImage = variant === 'logo' && Boolean(src) && !failed && Platform.OS === 'web'

  const mark = (
    <View
      accessibilityLabel={
        canShowImage ? 'Logo da empresa' : variant === 'initials' ? '' : 'Marca Hope Desk'
      }
      style={[
        styles.base,
        {
          width: canShowImage ? imageWidth : size,
          height: size,
          // Ladrilho de canto arredondado, e não disco: é a forma da marca no
          // padrão da retaguarda NewHope.
          borderRadius: canShowImage ? 0 : Radius.xl,
          backgroundColor: canShowImage ? 'transparent' : theme.primary,
        },
        style,
      ]}
    >
      {!canShowImage && (
        <Text
          numberOfLines={1}
          style={[
            styles.initials,
            {
              color: theme.onAccentText,
              fontSize: Math.max(11, Math.round(size * 0.4)),
              letterSpacing: Math.max(0.5, size * 0.02),
            },
          ]}
        >
          HD
        </Text>
      )}

      {canShowImage &&
        createElement('img', {
          src,
          // Vazio de propósito: quem anuncia a logo é o `accessibilityLabel` da
          // View acima, e assim o texto alternativo não pisca sobre o monograma
          // enquanto a imagem carrega.
          alt: '',
          onError: () => setFailed(true),
          style: {
            width: '100%',
            height: '100%',
            objectFit: 'contain',
            objectPosition: align === 'left' ? 'left center' : 'center',
          },
        })}
    </View>
  )

  if (canShowImage || !title) return mark
  return (
    <>
      {mark}
      <Text numberOfLines={1} style={titleStyle}>
        {title}
      </Text>
    </>
  )
}

const styles = StyleSheet.create({
  base: {
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  initials: {
    fontWeight: '800',
  },
})
