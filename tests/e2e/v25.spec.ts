import { expect, test, type Page } from '@playwright/test';

/** v1.25.0: pantalla Alimentos, marca de verificado y foto del código o de la etiqueta (PC sin cámara) */

async function captura(page: Page, nombre: string) {
  await page.waitForTimeout(250);
  await page.screenshot({ path: `capturas/${test.info().project.name}/${nombre}.png`, fullPage: true, animations: 'disabled' });
}

async function entrar(page: Page, email: string, nombre: string) {
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.goto('/');
  await page.getByRole('button', { name: 'Iniciar sesión' }).click();
  await page.getByLabel('Correo', { exact: true }).fill(email);
  await page.getByLabel('Contraseña', { exact: true }).fill('stoafit');
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page.getByText(new RegExp(`(Buen día|Buenas tardes|Buenas noches), ${nombre}`))).toBeVisible();
}

test('alimentos: crear, ver lo creado, verificar y buscar por foto del código', async ({ page, context }) => {
  // PC sin cámara: getUserMedia falla
  await context.addInitScript(() => { Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia: () => Promise.reject(new DOMException('no', 'NotFoundError')) } }); });
  await entrar(page, 'sofia@ejemplo.com', 'Sofía');
  await page.getByRole('link', { name: 'Alimentos' }).filter({ visible: true }).first().click();
  await expect(page).toHaveURL(/\/alimentos/);
  await expect(page.getByTestId('control-admin')).toContainText('Sos admin');

  // Crear un alimento para todos: queda verificado (lo cargó la admin) y aparece en "Para todos"
  await page.getByRole('button', { name: /Crear alimento/ }).click();
  await expect(page.getByTestId('foto-subir')).toBeVisible();
  await page.getByLabel('Nombre del alimento').fill('Chipa de almidón casera');
  await page.getByLabel('Calorías').fill('310');
  await page.getByRole('button', { name: 'Guardar alimento' }).click();
  await expect(page.getByText(/quedó cargado para todos/)).toBeVisible();
  const fila = page.getByTestId('mi-alimento').filter({ hasText: 'Chipa de almidón casera' });
  await expect(fila).toBeVisible();
  await expect(fila.getByTestId('sello-verificado')).toBeVisible();

  // Por verificar: el producto que cargó Lucas
  await page.getByRole('tab', { name: /Por verificar/ }).click();
  const pendiente = page.getByTestId('mi-alimento').filter({ hasText: 'Galletitas de maíz' });
  await expect(pendiente.getByTestId('sello-sin-verificar')).toBeVisible();
  await captura(page, '99-alimentos');
  await pendiente.getByRole('button', { name: 'Verificar', exact: true }).click();
  await expect(page.getByText('Galletitas de maíz quedó verificado')).toBeVisible();
  await expect(page.getByTestId('mi-alimento').filter({ hasText: 'Galletitas de maíz' })).toHaveCount(0);

  // Buscar por código subiendo una foto (sin cámara)
  await page.getByRole('button', { name: /Buscar por código/ }).click();
  await expect(page.getByText(/Subí una foto del código/)).toBeVisible();
  await page.getByLabel('Foto del código de barras').setInputFiles('tests/e2e/fixtures/codigo-7840000000128.png');
  await expect(page.getByTestId('codigo-de-foto')).toContainText('7840000000128', { timeout: 20000 });
  await captura(page, '99b-codigo-por-foto');
  await page.getByTestId('codigo-de-foto').getByRole('button', { name: 'Usar este' }).click();
  await expect(page.getByTestId('aviso-codigo')).toContainText('7840000000128');
});

test('alimentos: un usuario común ve sus creados sin poder verificar', async ({ page }) => {
  await entrar(page, 'lucas@ejemplo.com', 'Lucas');
  await page.goto('/alimentos');
  await expect(page.getByTestId('control-admin')).toHaveCount(0);
  await expect(page.getByRole('tab', { name: /Por verificar/ })).toHaveCount(0);
  const suyo = page.getByTestId('mi-alimento').filter({ hasText: 'Galletitas de maíz' });
  await expect(suyo.getByTestId('sello-sin-verificar')).toBeVisible();
  await suyo.getByRole('button').first().click();
  await expect(page.getByText('Solo un administrador puede corregirlo')).toBeVisible();
});
