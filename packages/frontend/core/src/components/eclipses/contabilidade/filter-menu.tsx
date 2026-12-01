// EclipSes: filtro da contabilidade no padrão do AFFiNE (botão com seta + menu com o item marcado),
// no lugar do <select> nativo do navegador.
import { Menu, MenuItem, MenuTrigger } from '@affine/component';

import * as styles from './accounting-panel.css';

export type FilterOption = { value: string; label: string };

export const FilterMenu = ({
  value,
  options,
  onChange,
  disabled,
}: {
  value: string;
  options: FilterOption[];
  onChange: (value: string) => void;
  disabled?: boolean;
}) => {
  const current = options.find(option => option.value === value);
  return (
    <Menu
      items={options.map(option => (
        <MenuItem
          key={option.value || 'all'}
          selected={option.value === value}
          onSelect={() => onChange(option.value)}
        >
          {option.label}
        </MenuItem>
      ))}
      contentOptions={{ align: 'end', className: styles.filterMenu }}
    >
      <MenuTrigger className={styles.filter} disabled={disabled}>
        {current?.label ?? '—'}
      </MenuTrigger>
    </Menu>
  );
};
