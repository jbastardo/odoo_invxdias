import axios from 'axios';

export class OdooAPI {
  async authenticate() {
    // La autenticación se gestiona de forma segura en el backend (/api/odoo/call)
  }

  async callKw(model: string, method: string, args: any[], kwargs: any = {}) {
    try {
      const response = await axios.post(
        '/api/odoo/call',
        {
          model,
          method,
          args,
          kwargs,
        },
        { withCredentials: true }
      );

      if (response.data.error) {
        throw new Error(response.data.error);
      }
      return response.data.result;
    } catch (err: any) {
      if (err?.response?.status === 401) {
        window.dispatchEvent(new Event('onprotec:unauthorized'));
      }
      throw err;
    }
  }

  /**
   * Obtiene todos los productos vendibles y almacenables con su inventario.
   */
  async getProducts() {
    return this.callKw('product.product', 'search_read', [
      [['type', '=', 'product'], ['sale_ok', '=', true]]
    ], {
      fields: ['id', 'display_name', 'default_code', 'standard_price', 'list_price', 'qty_available', 'categ_id', 'brand_id', 'seller_ids'],
      limit: 0
    });
  }

  /**
   * Obtiene la información de proveedores asociados a los productos.
   */
  async getSupplierInfo() {
    return this.callKw('product.supplierinfo', 'search_read', [
      []
    ], {
      fields: ['id', 'partner_id'],
      limit: 0
    });
  }

  /**
   * Obtiene las líneas de factura (ventas reales) de un período de tiempo.
   * @param dateFrom Fecha inicio (YYYY-MM-DD)
   * @param dateTo Fecha fin (YYYY-MM-DD)
   */
  async getInvoiceLines(dateFrom: string, dateTo: string) {
    return this.callKw('account.move.line', 'search_read', [
      [
        ['move_id.move_type', '=', 'out_invoice'],
        ['move_id.state', '=', 'posted'],
        ['display_type', '=', 'product'],
        ['date', '>=', dateFrom],
        ['date', '<=', dateTo]
      ]
    ], {
      fields: ['id', 'product_id', 'quantity', 'date', 'price_subtotal'],
      limit: 0
    });
  }
}

