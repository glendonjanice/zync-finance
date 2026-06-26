export interface Wallet {
    id: string;
    name: string;
    balance: number;
    icon: string;
    type: string;
    color: string;
    is_default: number;
  }
  
  export interface Category {
    id: string;
    name: string;
    icon: string;
    color: string;
    type: string;
    budget_limit: number;
  }
  
  export interface Transaction {
    id: string;
    amount: number;
    description: string;
    type: string;
    category_id: string;
    wallet_id: string;
    recurring_id?: string;
    date: string;
    is_recurring: number;
    category_name?: string;
    wallet_name?: string;
    category_icon?: string;
  }
  
  export interface Goal {
    id: string;
    name: string;
    target_amount: number;
    current_amount: number;
    deadline: string | null;   // kosong jika tidak diset
    color: string;
  }
  
  export interface RecurringBill {
    id: string;
    name: string;
    amount: number;
    due_date: number;
    category_id: string;
    last_processed_month: string;
    is_active: number;
    category_color?: string;
  }