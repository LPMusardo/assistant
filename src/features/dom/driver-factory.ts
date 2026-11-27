import type { PageDriver } from './page-driver';
import { PageControllerDriver } from './strategies/page-controller.strategy';

export type PageDriverId = 'page-controller';

/** Point unique de sélection de la stratégie DOM (ajouter ici une CdpDriver plus tard). */
export function createPageDriver(id: PageDriverId = 'page-controller'): PageDriver {
  switch (id) {
    case 'page-controller':
      return new PageControllerDriver();
  }
}
