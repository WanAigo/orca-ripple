import Svg, { Path } from 'react-native-svg'
import { useMobileColors } from '../../theme/use-mobile-color-scheme'

type Props = {
  size?: number
  color?: string
}

export function OrcaLogo({ size = 24, color: colorProp }: Props) {
  const colors = useMobileColors()
  const color = colorProp ?? colors.textPrimary
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path
        fill={color}
        fillRule="evenodd"
        d="M12 1a3 3 0 1 0 0 6a3 3 0 1 0 0-6M12 8a11 7 0 1 0 0 14a11 7 0 1 0 0-14M12 10a9 5 0 1 0 0 10a9 5 0 1 0 0-10M12 12a6 3 0 1 0 0 6a6 3 0 1 0 0-6M12 14a3 1 0 1 0 0 2a3 1 0 1 0 0-2"
      />
    </Svg>
  )
}
