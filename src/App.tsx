import { useEffect, useState, useMemo, type FormEvent } from 'react';
import { Package, TrendingUp, Calendar, AlertTriangle, Filter, RefreshCw, Box, Bot, X, ChevronLeft, ChevronRight, ArrowUpDown, Search, LogOut, ShieldCheck, KeyRound } from 'lucide-react';
import { OdooAPI } from './api/OdooAPI';
import './App.css';

// Interfaz para el producto procesado
interface ProcessedProduct {
  id: number;
  name: string;
  sku: string;
  category: string;
  brand: string;
  supplier: string;
  stock: number;
  cost: number;
  avgSalePrice: number;
  marginPercent: number;
  isTheoreticalMargin: boolean;
  salesInPeriod: number;
  salesVelocityPerDay: number;
  daysOfInventory: number | typeof Infinity;
  statusText: string;
  statusColor: string;
}

function InventoryDashboard({ userEmail, onLogout }: { userEmail: string; onLogout: () => void }) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Raw data from API
  const [products, setProducts] = useState<any[]>([]);
  const [suppliers, setSuppliers] = useState<any[]>([]);
  const [invoiceLines, setInvoiceLines] = useState<any[]>([]);

  // Period settings (in days)
  const [periodDays, setPeriodDays] = useState(90);

  // Filter state
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('');
  const [selectedBrand, setSelectedBrand] = useState('');
  const [selectedSupplier, setSelectedSupplier] = useState('');
  const [selectedStatus, setSelectedStatus] = useState('');

  // Pagination & Sorting
  const [currentPage, setCurrentPage] = useState(1);
  const [sortConfig, setSortConfig] = useState<{key: keyof ProcessedProduct, direction: 'asc'|'desc'} | null>(null);
  const itemsPerPage = 15;

  // AI Modal
  const [showAIModal, setShowAIModal] = useState(false);
  const [aiSuggestions, setAiSuggestions] = useState<any[]>([]);

  // Reset pagination on filter change
  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, selectedCategory, selectedBrand, selectedSupplier, selectedStatus, periodDays]);

  useEffect(() => {
    fetchData();
  }, [periodDays]);

  const fetchData = async () => {
    setLoading(true);
    setError(null);
    try {
      const api = new OdooAPI();

      const dateTo = new Date();
      const dateFrom = new Date();
      dateFrom.setDate(dateTo.getDate() - periodDays);

      const toStr = dateTo.toISOString().split('T')[0];
      const fromStr = dateFrom.toISOString().split('T')[0];

      const [prods, supps, lines] = await Promise.all([
        api.getProducts().catch(() => []),
        api.getSupplierInfo().catch(() => []),
        api.getInvoiceLines(fromStr, toStr).catch(() => [])
      ]);

      setProducts(prods);
      setSuppliers(supps);
      setInvoiceLines(lines);
    } catch (err: any) {
      setError(err.message || 'Error de conexión con Odoo');
    } finally {
      setLoading(false);
    }
  };

  // --- Data Processing --- //
  const processedData = useMemo(() => {
    if (!products.length) return [];

    // Map suppliers by ID
    const suppMap: Record<number, string> = {};
    suppliers.forEach((s) => {
      // In Odoo 16, partner is in partner_id
      const partner = s.partner_id;
      if (Array.isArray(partner) && partner.length > 1) {
        suppMap[s.id] = partner[1];
      } else {
        suppMap[s.id] = 'Desconocido';
      }
    });

    // Sum sales and revenue by product_id
    const salesMap: Record<number, number> = {};
    const revenueMap: Record<number, number> = {};
    invoiceLines.forEach((line) => {
      if (line.product_id && Array.isArray(line.product_id)) {
        const prodId = line.product_id[0];
        salesMap[prodId] = (salesMap[prodId] || 0) + (Number(line.quantity) || 0);
        revenueMap[prodId] = (revenueMap[prodId] || 0) + (Number(line.price_subtotal) || 0);
      }
    });

    return products.map((p): ProcessedProduct => {
      // Find main supplier
      let supplierName = 'No asignado';
      if (p.seller_ids && p.seller_ids.length > 0) {
        supplierName = suppMap[p.seller_ids[0]] || 'Proveedor ID ' + p.seller_ids[0];
      }

      const salesInPeriod = salesMap[p.id] || 0;
      const revenueInPeriod = revenueMap[p.id] || 0;
      const salesVelocityPerDay = salesInPeriod / periodDays;
      
      let daysOfInventory = Infinity;
      if (salesVelocityPerDay > 0) {
        daysOfInventory = Math.round(p.qty_available / salesVelocityPerDay);
      }

      // Cost and Selling Price calculation
      const cost = Number(p.standard_price) || 0;
      const listPrice = Number(p.list_price) || 0;
      let avgSalePrice = 0;
      let marginPercent = 0;
      let isTheoreticalMargin = false;

      if (salesInPeriod > 0) {
        // Ventas reales en el período: promedio ponderado
        avgSalePrice = revenueInPeriod / salesInPeriod;
        // Margen sobre Ventas: ((Precio Promedio - Costo) / Precio Promedio) * 100
        if (avgSalePrice > 0) {
          marginPercent = ((avgSalePrice - cost) / avgSalePrice) * 100;
        } else {
          marginPercent = 0;
        }
        isTheoreticalMargin = false;
      } else {
        // Sin ventas consumadas en el período: cálculo teórico con Precio de Lista/Catálogo vs Costo
        avgSalePrice = listPrice;
        if (listPrice > 0) {
          marginPercent = ((listPrice - cost) / listPrice) * 100;
        } else {
          marginPercent = 0;
        }
        isTheoreticalMargin = true;
      }

      let statusColor = 'var(--success-color)';
      let statusText = 'Saludable';
      
      if (p.qty_available <= 0) {
        statusColor = 'gray';
        statusText = 'Agotado';
      } else if (daysOfInventory === Infinity) {
        statusColor = 'var(--danger-color)';
        statusText = 'Estancado';
      } else if (daysOfInventory > 180) {
        statusColor = '#f59e0b'; // Warning/Yellow
        statusText = 'Lento (>180d)';
      } else if (daysOfInventory < 15) {
        statusColor = '#3b82f6'; // Blue
        statusText = 'Próx. a Agotarse';
      }

      return {
        id: p.id,
        name: p.display_name,
        sku: p.default_code || '',
        category: p.categ_id ? p.categ_id[1] : 'Sin Categoría',
        brand: p.brand_id ? p.brand_id[1] : 'Genérico',
        supplier: supplierName,
        stock: p.qty_available || 0,
        cost,
        avgSalePrice,
        marginPercent,
        isTheoreticalMargin,
        salesInPeriod,
        salesVelocityPerDay,
        daysOfInventory,
        statusText,
        statusColor
      };
    });
  }, [products, suppliers, invoiceLines, periodDays]);

  // --- Filtering & Sorting --- //
  const filteredAndSortedData = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();

    let result = processedData.filter(p => {
      const matchSearch = !term ||
        p.name.toLowerCase().includes(term) ||
        (p.sku && p.sku.toLowerCase().includes(term));
      const matchCat = selectedCategory ? p.category === selectedCategory : true;
      const matchBrand = selectedBrand ? p.brand === selectedBrand : true;
      const matchSupp = selectedSupplier ? p.supplier === selectedSupplier : true;
      const matchStatus = selectedStatus ? p.statusText === selectedStatus : true;
      return matchSearch && matchCat && matchBrand && matchSupp && matchStatus;
    });

    if (sortConfig !== null) {
      result.sort((a, b) => {
        const aValue = a[sortConfig.key];
        const bValue = b[sortConfig.key];
        
        if (aValue === Infinity && bValue !== Infinity) return sortConfig.direction === 'asc' ? 1 : -1;
        if (bValue === Infinity && aValue !== Infinity) return sortConfig.direction === 'asc' ? -1 : 1;
        
        if (typeof aValue === 'number' && typeof bValue === 'number') {
          return sortConfig.direction === 'asc' ? aValue - bValue : bValue - aValue;
        }

        const strA = String(aValue || '').toLowerCase();
        const strB = String(bValue || '').toLowerCase();
        if (strA < strB) {
          return sortConfig.direction === 'asc' ? -1 : 1;
        }
        if (strA > strB) {
          return sortConfig.direction === 'asc' ? 1 : -1;
        }
        return 0;
      });
    }

    return result;
  }, [processedData, searchTerm, selectedCategory, selectedBrand, selectedSupplier, selectedStatus, sortConfig]);

  // --- Pagination --- //
  const totalPages = Math.ceil(filteredAndSortedData.length / itemsPerPage);
  const paginatedData = useMemo(() => {
    const startIndex = (currentPage - 1) * itemsPerPage;
    return filteredAndSortedData.slice(startIndex, startIndex + itemsPerPage);
  }, [filteredAndSortedData, currentPage]);

  const requestSort = (key: keyof ProcessedProduct) => {
    let direction: 'asc' | 'desc' = 'asc';
    if (sortConfig && sortConfig.key === key && sortConfig.direction === 'asc') {
      direction = 'desc';
    }
    setSortConfig({ key, direction });
  };

  // --- AI Suggestions --- //
  const generateAISuggestions = () => {
    // Only suggest items that have velocity > 0 and stock covers less than 30 days
    const suggestions = filteredAndSortedData.filter(p => p.salesVelocityPerDay > 0 && p.daysOfInventory < 30).map(p => {
      // Suggest enough to have 30 days of inventory
      const targetStock = Math.ceil(p.salesVelocityPerDay * 30);
      const toBuy = targetStock - p.stock;
      return { ...p, suggestedPurchase: toBuy > 0 ? toBuy : 0 };
    }).filter(p => p.suggestedPurchase > 0);
    
    // Sort by highest suggested purchase
    suggestions.sort((a, b) => b.suggestedPurchase - a.suggestedPurchase);
    
    setAiSuggestions(suggestions);
    setShowAIModal(true);
  };

  // --- Unique Options for Selects --- //
  const categories = Array.from(new Set(processedData.map(p => p.category))).sort();
  const brands = Array.from(new Set(processedData.map(p => p.brand))).sort();
  const supplierNames = Array.from(new Set(processedData.map(p => p.supplier))).sort();
  const statuses = Array.from(new Set(processedData.map(p => p.statusText))).sort();

  // --- Export to CSV --- //
  const exportToCSV = () => {
    if (filteredAndSortedData.length === 0) return;
    
    // Headers
    const headers = [
      'SKU',
      'Producto',
      'Marca',
      'Categoría',
      'Proveedor',
      `Ventas (${periodDays}d)`,
      'Stock Actual',
      'Costo ($)',
      'Precio Prom. Venta ($)',
      'Utilidad (%)',
      'Tipo Utilidad',
      'Días de Inv.',
      'Estado'
    ];
    
    // Rows
    const rows = filteredAndSortedData.map(p => [
      `"${p.sku.replace(/"/g, '""')}"`,
      `"${p.name.replace(/"/g, '""')}"`,
      `"${p.brand}"`,
      `"${p.category}"`,
      `"${p.supplier}"`,
      p.salesInPeriod,
      p.stock,
      p.cost.toFixed(2),
      p.avgSalePrice.toFixed(2),
      `${p.marginPercent.toFixed(1)}%`,
      p.isTheoreticalMargin ? 'Teórica (Catálogo vs Costo)' : 'Real (Facturación)',
      p.daysOfInventory === Infinity ? 'Infinito' : p.daysOfInventory,
      `"${p.statusText}"`
    ]);

    const csvContent = [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
    
    const blob = new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `analisis_inventario_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // --- Metrics --- //
  const totalStock = filteredAndSortedData.reduce((acc, p) => acc + p.stock, 0);
  const totalSales = filteredAndSortedData.reduce((acc, p) => acc + p.salesInPeriod, 0);
  
  // Promedio ponderado de días de inventario
  let avgDays = Infinity;
  const avgSalesPerDay = totalSales / periodDays;
  if (avgSalesPerDay > 0) {
    avgDays = Math.round(totalStock / avgSalesPerDay);
  }

  return (
    <div className="dashboard-container">
      <nav className="top-navbar">
        <div className="logo-container">
          <Box className="logo-icon" />
          <span className="logo-text">InvX</span>
        </div>
        <ul className="nav-links">
          <li className="active"><TrendingUp size={18}/> Análisis Días</li>
          <li onClick={fetchData} style={{ cursor: 'pointer', color: 'var(--text-secondary)' }}>
            <RefreshCw size={18} /> Actualizar Datos
          </li>
          <li style={{ cursor: 'default', color: 'var(--text-secondary)', fontSize: '0.85rem' }}>
            {userEmail}
          </li>
          <li onClick={onLogout} style={{ cursor: 'pointer', color: '#f87171' }}>
            <LogOut size={18} /> Cerrar Sesión
          </li>
        </ul>
      </nav>

      <main className="main-content">
        <header className="header">
          <h1>Análisis de Días de Inventario</h1>
          
          <div className="period-selector" style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <span style={{ fontWeight: 600 }}>Período de Ventas:</span>
            <select 
              value={periodDays} 
              onChange={(e) => setPeriodDays(Number(e.target.value))}
              className="modern-select"
            >
              <option value={30}>Último Mes (30 días)</option>
              <option value={90}>Último Trimestre (Q - 90 días)</option>
              <option value={180}>Último Semestre (180 días)</option>
              <option value={365}>Último Año (365 días)</option>
            </select>
          </div>
        </header>

        {error && (
          <div className="error-banner">
            <AlertTriangle />
            <span>{error}</span>
          </div>
        )}

        {loading ? (
          <div className="loading-screen" style={{ minHeight: '400px' }}>
            <div className="loader"></div>
            <p>Calculando promedios y conectando con Odoo...</p>
          </div>
        ) : (
          <>
            {/* KPI Cards */}
            <div className="stats-grid">
              <div className="stat-card">
                <div className="stat-icon"><Package /></div>
                <div className="stat-info">
                  <h3>Total Unidades en Stock</h3>
                  <p>{totalStock.toLocaleString()}</p>
                </div>
              </div>
              <div className="stat-card">
                <div className="stat-icon"><TrendingUp /></div>
                <div className="stat-info">
                  <h3>Unid. Vendidas (Período)</h3>
                  <p>{totalSales.toLocaleString()}</p>
                </div>
              </div>
              <div className="stat-card" style={{ borderLeft: avgDays > 180 ? '4px solid var(--danger-color)' : '4px solid var(--success-color)' }}>
                <div className="stat-icon"><Calendar /></div>
                <div className="stat-info">
                  <h3>Promedio Días Inv.</h3>
                  <p>{avgDays === Infinity ? 'Estancado' : avgDays + ' días'}</p>
                </div>
              </div>
            </div>

            {/* Filters */}
            <div className="filters-bar" style={{ display: 'flex', gap: '15px', marginBottom: '20px', background: 'var(--panel-bg)', padding: '15px', borderRadius: '12px', flexWrap: 'wrap', alignItems: 'center' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <Filter size={18} />
                <strong>Filtros:</strong>
              </div>

              {/* Buscador de productos por Nombre o SKU */}
              <div className="search-input-wrapper">
                <Search size={16} className="search-icon" />
                <input
                  type="text"
                  placeholder="Buscar por nombre o SKU..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="modern-search-input"
                />
                {searchTerm && (
                  <button 
                    type="button" 
                    onClick={() => setSearchTerm('')} 
                    className="clear-search-btn"
                    title="Limpiar búsqueda"
                  >
                    <X size={14} />
                  </button>
                )}
              </div>

              <select className="modern-select" value={selectedStatus} onChange={(e) => setSelectedStatus(e.target.value)}>
                <option value="">Todos los Estados</option>
                {statuses.map(s => <option key={s} value={s}>{s}</option>)}
              </select>
              <select className="modern-select" value={selectedCategory} onChange={(e) => setSelectedCategory(e.target.value)}>
                <option value="">Todas las Categorías</option>
                {categories.map(c => <option key={c} value={c}>{c}</option>)}
              </select>
              <select className="modern-select" value={selectedBrand} onChange={(e) => setSelectedBrand(e.target.value)}>
                <option value="">Todas las Marcas</option>
                {brands.map(b => <option key={b} value={b}>{b}</option>)}
              </select>
              <select className="modern-select" value={selectedSupplier} onChange={(e) => setSelectedSupplier(e.target.value)}>
                <option value="">Todos los Proveedores</option>
                {supplierNames.map(s => <option key={s} value={s}>{s}</option>)}
              </select>
              
              <button 
                onClick={generateAISuggestions}
                style={{ marginLeft: 'auto', background: 'var(--success)', color: 'white', border: 'none', padding: '8px 16px', borderRadius: '8px', cursor: 'pointer', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '8px' }}
              >
                <Bot size={18} /> 🤖 Sugerencia de Compras (IA)
              </button>
              
              <button 
                onClick={exportToCSV}
                style={{ background: 'var(--primary)', color: 'white', border: 'none', padding: '8px 16px', borderRadius: '8px', cursor: 'pointer', fontWeight: 600 }}
              >
                📥 Exportar CSV
              </button>
            </div>

            {/* Data Table */}
            <div className="data-panel">
              <h2 style={{ marginBottom: '10px' }}>
                Análisis Detallado por Producto ({filteredAndSortedData.length} resultados)
                {searchTerm && <span style={{ fontSize: '0.85em', fontWeight: 400, color: 'var(--text-muted)', marginLeft: '8px' }}>filtrando por "{searchTerm}"</span>}
              </h2>
              <div className="table-responsive">
                <table className="modern-table">
                  <thead>
                    <tr>
                      <th onClick={() => requestSort('name')} className="sortable-th">
                        Producto <ArrowUpDown size={12} className={sortConfig?.key === 'name' ? 'active-sort' : ''}/>
                      </th>
                      <th onClick={() => requestSort('brand')} className="sortable-th">
                        Marca <ArrowUpDown size={12} className={sortConfig?.key === 'brand' ? 'active-sort' : ''}/>
                      </th>
                      <th onClick={() => requestSort('category')} className="sortable-th">
                        Categoría <ArrowUpDown size={12} className={sortConfig?.key === 'category' ? 'active-sort' : ''}/>
                      </th>
                      <th onClick={() => requestSort('supplier')} className="sortable-th">
                        Proveedor <ArrowUpDown size={12} className={sortConfig?.key === 'supplier' ? 'active-sort' : ''}/>
                      </th>
                      <th onClick={() => requestSort('salesInPeriod')} className="sortable-th">
                        Ventas ({periodDays}d) <ArrowUpDown size={12} className={sortConfig?.key === 'salesInPeriod' ? 'active-sort' : ''}/>
                      </th>
                      <th onClick={() => requestSort('stock')} className="sortable-th">
                        Stock <ArrowUpDown size={12} className={sortConfig?.key === 'stock' ? 'active-sort' : ''}/>
                      </th>
                      <th onClick={() => requestSort('marginPercent')} className="sortable-th" title="Utilidad sobre Ventas = ((Precio Promedio - Costo) / Precio Promedio) * 100">
                        % Utilidad <ArrowUpDown size={12} className={sortConfig?.key === 'marginPercent' ? 'active-sort' : ''}/>
                      </th>
                      <th onClick={() => requestSort('daysOfInventory')} className="sortable-th">
                        Días Inv. <ArrowUpDown size={12} className={sortConfig?.key === 'daysOfInventory' ? 'active-sort' : ''}/>
                      </th>
                      <th onClick={() => requestSort('statusText')} className="sortable-th">
                        Estado <ArrowUpDown size={12} className={sortConfig?.key === 'statusText' ? 'active-sort' : ''}/>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {paginatedData.length > 0 ? (
                      paginatedData.map((item) => {
                        // Determinar color de alerta
                        let statusColor = 'var(--success-color)';
                        let statusText = 'Saludable';
                        
                        if (item.stock <= 0) {
                          statusColor = 'gray';
                          statusText = 'Agotado';
                        } else if (item.daysOfInventory === Infinity) {
                          statusColor = 'var(--danger-color)';
                          statusText = 'Estancado';
                        } else if (item.daysOfInventory > 180) {
                          statusColor = '#f59e0b'; // Warning/Yellow
                          statusText = 'Lento (>180d)';
                        } else if (item.daysOfInventory < 15) {
                          statusColor = '#3b82f6'; // Blue
                          statusText = 'Próx. a Agotarse';
                        }

                        return (
                          <tr key={item.id}>
                            <td>
                              {item.sku && <span className="sku-badge" title="SKU / Código Odoo">{item.sku}</span>}
                              <strong>{item.name}</strong>
                            </td>
                            <td>{item.brand}</td>
                            <td>{item.category}</td>
                            <td><span style={{ fontSize: '0.85em', color: 'var(--text-secondary)' }}>{item.supplier}</span></td>
                            <td>{item.salesInPeriod}</td>
                            <td style={{ fontWeight: 'bold' }}>{item.stock}</td>
                            <td>
                              <div className="margin-cell">
                                {item.isTheoreticalMargin ? (
                                  <span 
                                    className="theoretical-margin-badge" 
                                    title={`Cálculo teórico basado en Precio de Lista ($${item.avgSalePrice.toFixed(2)}) y Costo ($${item.cost.toFixed(2)}). Sin ventas consumadas en los últimos ${periodDays} días.`}
                                  >
                                    {item.marginPercent >= 0 ? `~${item.marginPercent.toFixed(1)}%` : `${item.marginPercent.toFixed(1)}%`}
                                    <span className="theoretical-tag">Teórica</span>
                                  </span>
                                ) : (
                                  <span 
                                    className={`margin-real ${item.marginPercent >= 0 ? 'positive' : 'negative'}`}
                                    title={`Margen Real: P. Venta Promedio: $${item.avgSalePrice.toFixed(2)} | Costo: $${item.cost.toFixed(2)}`}
                                  >
                                    {item.marginPercent >= 0 ? `+${item.marginPercent.toFixed(1)}%` : `${item.marginPercent.toFixed(1)}%`}
                                  </span>
                                )}
                                <span className="margin-subtext">
                                  {item.isTheoreticalMargin ? `Lista: $${item.avgSalePrice.toFixed(2)}` : `Venta: $${item.avgSalePrice.toFixed(2)}`} | Costo: ${item.cost.toFixed(2)}
                                </span>
                              </div>
                            </td>
                            <td style={{ fontWeight: 'bold', color: item.daysOfInventory === Infinity ? 'var(--danger-color)' : 'inherit' }}>
                              {item.daysOfInventory === Infinity ? '∞' : item.daysOfInventory}
                            </td>
                            <td>
                              <span style={{ 
                                background: statusColor + '20', 
                                color: statusColor, 
                                padding: '4px 8px', 
                                borderRadius: '12px', 
                                fontSize: '0.85em',
                                fontWeight: 600
                              }}>
                                {statusText}
                              </span>
                            </td>
                          </tr>
                        );
                      })
                    ) : (
                      <tr>
                        <td colSpan={9} className="empty-state">
                          {searchTerm 
                            ? `No hay productos que coincidan con "${searchTerm}" y los filtros aplicados.` 
                            : 'No hay productos que coincidan con los filtros'}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              
              {/* Pagination Controls */}
              {totalPages > 1 && (
                <div className="pagination">
                  <span>Página {currentPage} de {totalPages}</span>
                  <div className="pagination-controls">
                    <button disabled={currentPage === 1} onClick={() => setCurrentPage(p => p - 1)}><ChevronLeft size={16} /></button>
                    <button disabled={currentPage === totalPages} onClick={() => setCurrentPage(p => p + 1)}><ChevronRight size={16} /></button>
                  </div>
                </div>
              )}
            </div>
          </>
        )}
      </main>

      {/* AI Modal */}
      {showAIModal && (
        <div className="modal-overlay" onClick={() => setShowAIModal(false)}>
          <div className="modal-content" onClick={e => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem' }}>
              <h2 style={{ display: 'flex', alignItems: 'center', gap: '10px' }}><Bot color="var(--primary)" /> Plan de Compras Inteligente</h2>
              <X style={{ cursor: 'pointer' }} onClick={() => setShowAIModal(false)} />
            </div>
            
            <p style={{ color: 'var(--text-muted)', marginBottom: '1.5rem', lineHeight: '1.5' }}>
              Basado en los filtros actuales y las ventas de los últimos {periodDays} días, este algoritmo calcula las compras necesarias para mantener un stock de seguridad de <strong>30 días</strong>.
            </p>

            <div className="table-responsive">
              <table className="modern-table">
                <thead>
                  <tr>
                    <th>Producto</th>
                    <th>Proveedor</th>
                    <th>Ventas Diarias</th>
                    <th>Stock Actual</th>
                    <th>Sugerencia de Compra (Unid)</th>
                  </tr>
                </thead>
                <tbody>
                  {aiSuggestions.length > 0 ? aiSuggestions.map(s => (
                    <tr key={s.id}>
                      <td><strong>{s.name}</strong></td>
                      <td>{s.supplier}</td>
                      <td>{s.salesVelocityPerDay.toFixed(2)}</td>
                      <td>{s.stock}</td>
                      <td style={{ color: 'var(--success)', fontWeight: 'bold', fontSize: '1.1em' }}>+{s.suggestedPurchase}</td>
                    </tr>
                  )) : (
                    <tr>
                      <td colSpan={5} className="empty-state">Tu inventario está sano. No hay sugerencias de compras urgentes para esta selección.</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function App() {
  const [checking, setChecking] = useState(true);
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [email, setEmail] = useState('');
  const [token, setToken] = useState('');
  const [totp, setTotp] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch('/api/auth/me', { credentials: 'include' })
      .then(async (res) => {
        if (!res.ok) return null;
        return res.json();
      })
      .then((data) => {
        if (!active) return;
        if (data?.authenticated && data?.email) {
          setUserEmail(data.email);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setChecking(false);
      });

    const handleUnauthorized = () => {
      setUserEmail(null);
      setAuthError('Tu sesión expiró. Ingresa nuevamente.');
    };
    window.addEventListener('onprotec:unauthorized', handleUnauthorized);
    return () => {
      active = false;
      window.removeEventListener('onprotec:unauthorized', handleUnauthorized);
    };
  }, []);

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setAuthError(null);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          email: email.trim().toLowerCase(),
          token,
          totp: totp.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.authenticated) {
        setAuthError(data?.error || 'No se pudo iniciar sesión');
        return;
      }
      setUserEmail(data.email);
      setToken('');
      setTotp('');
    } catch {
      setAuthError('Error de conexión con el servidor');
    } finally {
      setSubmitting(false);
    }
  };

  const handleLogout = async () => {
    try {
      await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' });
    } catch {
      // ignore network failure on logout
    }
    setUserEmail(null);
  };

  if (checking) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#0f172a', color: '#e2e8f0' }}>
        Verificando sesión corporativa...
      </div>
    );
  }

  if (!userEmail) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'linear-gradient(135deg, #0b1120 0%, #172554 100%)', padding: '1.5rem' }}>
        <div style={{ width: '100%', maxWidth: '420px', background: '#0f172a', border: '1px solid rgba(148, 163, 184, 0.25)', borderRadius: '16px', padding: '2rem', boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.6)', color: '#f8fafc' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '0.5rem' }}>
            <ShieldCheck size={28} color="#38bdf8" />
            <h1 style={{ fontSize: '1.25rem', fontWeight: 700, margin: 0 }}>Inventario por Días OnProtec</h1>
          </div>
          <p style={{ fontSize: '0.875rem', color: '#94a3b8', marginTop: 0, marginBottom: '1.5rem' }}>
            Acceso corporativo protegido con Token + 2FA (TOTP)
          </p>

          {authError && (
            <div style={{ background: 'rgba(239, 68, 68, 0.15)', border: '1px solid rgba(239, 68, 68, 0.4)', color: '#fca5a5', borderRadius: '8px', padding: '0.75rem', fontSize: '0.85rem', marginBottom: '1rem' }}>
              {authError}
            </div>
          )}

          <form onSubmit={handleLogin} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <div>
              <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, color: '#cbd5e1', marginBottom: '0.35rem' }}>
                Correo corporativo (@onprotec.com)
              </label>
              <input
                type="email"
                required
                autoComplete="username"
                placeholder="usuario@onprotec.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                style={{ width: '100%', padding: '0.65rem 0.75rem', borderRadius: '8px', border: '1px solid #334155', background: '#1e293b', color: '#f8fafc', fontSize: '0.95rem', boxSizing: 'border-box' }}
              />
            </div>

            <div>
              <label style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.8rem', fontWeight: 600, color: '#cbd5e1', marginBottom: '0.35rem' }}>
                <KeyRound size={14} /> Token de acceso
              </label>
              <input
                type="password"
                required
                autoComplete="current-password"
                placeholder="Token asignado en Secret Vault"
                value={token}
                onChange={(e) => setToken(e.target.value)}
                style={{ width: '100%', padding: '0.65rem 0.75rem', borderRadius: '8px', border: '1px solid #334155', background: '#1e293b', color: '#f8fafc', fontSize: '0.95rem', boxSizing: 'border-box' }}
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, color: '#cbd5e1', marginBottom: '0.35rem' }}>
                Código 2FA (6 dígitos)
              </label>
              <input
                type="text"
                required
                inputMode="numeric"
                pattern="[0-9]{6}"
                maxLength={6}
                placeholder="000000"
                value={totp}
                onChange={(e) => setTotp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                style={{ width: '100%', padding: '0.65rem 0.75rem', borderRadius: '8px', border: '1px solid #334155', background: '#1e293b', color: '#f8fafc', fontSize: '1.1rem', letterSpacing: '0.25em', textAlign: 'center', boxSizing: 'border-box' }}
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              style={{ marginTop: '0.25rem', padding: '0.75rem', borderRadius: '8px', border: 'none', background: '#0284c7', color: '#ffffff', fontWeight: 600, fontSize: '0.95rem', cursor: submitting ? 'not-allowed' : 'pointer', opacity: submitting ? 0.7 : 1 }}
            >
              {submitting ? 'Verificando...' : 'Ingresar a Inventario'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  return <InventoryDashboard userEmail={userEmail} onLogout={handleLogout} />;
}

export default App;
