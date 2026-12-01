// EclipSes: panel under the title of an employee's page — the same block as on
// "Funcionários" (clock in/out, today's agenda, shift), without the photo.
import * as styles from './employee-block.css';
import { EmployeeBlock } from './employee-block';
import { useEmployee } from './use-employees';

export const EmployeePanel = ({
  employeeId,
}: {
  docId: string;
  employeeId: string;
}) => {
  const { employee } = useEmployee(employeeId);
  return (
    <div className={styles.container} data-eclipses-employee-panel>
      <div className={styles.root}>
        {employee ? (
          <EmployeeBlock employee={employee} variant="page" />
        ) : (
          <div className={styles.empty}>
            Funcionário não encontrado. Ele pode ter sido removido em
            Funcionários.
          </div>
        )}
      </div>
    </div>
  );
};
