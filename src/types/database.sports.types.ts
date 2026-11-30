// Official Supabase CLI output from isolated LOCAL C schema. No hosted parity assumed; do not edit manually.

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type Database = {
  public: {
    Tables: {
      group_invitations: {
        Row: {
          accepted_at: string | null;
          accepted_by: string | null;
          accepted_member_id: string | null;
          created_at: string;
          created_by: string;
          expires_at: string;
          group_id: string;
          id: string;
          max_uses: number;
          recipient_email: string | null;
          revocation_reason: string | null;
          revoked_at: string | null;
          role: string;
          token_hash: string;
          updated_at: string;
          uses_count: number;
        };
        ComputedFields: never;
        Insert: {
          accepted_at?: string | null;
          accepted_by?: string | null;
          accepted_member_id?: string | null;
          created_at?: string;
          created_by?: string;
          expires_at: string;
          group_id: string;
          id?: string;
          max_uses?: number;
          recipient_email?: string | null;
          revocation_reason?: string | null;
          revoked_at?: string | null;
          role: string;
          token_hash: string;
          updated_at?: string;
          uses_count?: number;
        };
        Update: {
          accepted_at?: string | null;
          accepted_by?: string | null;
          accepted_member_id?: string | null;
          created_at?: string;
          created_by?: string;
          expires_at?: string;
          group_id?: string;
          id?: string;
          max_uses?: number;
          recipient_email?: string | null;
          revocation_reason?: string | null;
          revoked_at?: string | null;
          role?: string;
          token_hash?: string;
          updated_at?: string;
          uses_count?: number;
        };
        Relationships: [
          {
            foreignKeyName: "group_invitations_group_id_fkey";
            columns: ["group_id"];
            isOneToOne: false;
            referencedRelation: "groups";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "invitation_member_scope";
            columns: ["group_id", "accepted_member_id"];
            isOneToOne: false;
            referencedRelation: "group_members";
            referencedColumns: ["group_id", "id"];
          },
        ];
      };
      group_members: {
        Row: {
          created_at: string;
          group_id: string;
          id: string;
          joined_at: string;
          player_id: string;
          role: string;
          status: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          group_id: string;
          id?: string;
          joined_at?: string;
          player_id: string;
          role?: string;
          status?: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          group_id?: string;
          id?: string;
          joined_at?: string;
          player_id?: string;
          role?: string;
          status?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "group_members_group_id_fkey";
            columns: ["group_id"];
            isOneToOne: false;
            referencedRelation: "groups";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "group_members_player_id_fkey";
            columns: ["player_id"];
            isOneToOne: false;
            referencedRelation: "players";
            referencedColumns: ["id"];
          },
        ];
      };
      group_pricing_policies: {
        Row: {
          casual_amount_cents: number | null;
          casual_enabled: boolean;
          created_at: string;
          due_day: number | null;
          effective_from: string;
          effective_until: string | null;
          group_id: string;
          id: string;
          monthly_amount_cents: number | null;
          monthly_enabled: boolean;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          casual_amount_cents?: number | null;
          casual_enabled: boolean;
          created_at?: string;
          due_day?: number | null;
          effective_from: string;
          effective_until?: string | null;
          group_id: string;
          id?: string;
          monthly_amount_cents?: number | null;
          monthly_enabled: boolean;
          updated_at?: string;
        };
        Update: {
          casual_amount_cents?: number | null;
          casual_enabled?: boolean;
          created_at?: string;
          due_day?: number | null;
          effective_from?: string;
          effective_until?: string | null;
          group_id?: string;
          id?: string;
          monthly_amount_cents?: number | null;
          monthly_enabled?: boolean;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "group_pricing_policies_group_id_fkey";
            columns: ["group_id"];
            isOneToOne: false;
            referencedRelation: "groups";
            referencedColumns: ["id"];
          },
        ];
      };
      group_schedules: {
        Row: {
          created_at: string;
          duration_minutes: number;
          ends_on: string | null;
          group_id: string;
          id: string;
          interval_weeks: number;
          is_active: boolean;
          recurrence_type: string;
          starts_at_local: string;
          starts_on: string;
          updated_at: string;
          venue_id: string | null;
          weekday: number;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          duration_minutes: number;
          ends_on?: string | null;
          group_id: string;
          id?: string;
          interval_weeks: number;
          is_active?: boolean;
          recurrence_type: string;
          starts_at_local: string;
          starts_on: string;
          updated_at?: string;
          venue_id?: string | null;
          weekday: number;
        };
        Update: {
          created_at?: string;
          duration_minutes?: number;
          ends_on?: string | null;
          group_id?: string;
          id?: string;
          interval_weeks?: number;
          is_active?: boolean;
          recurrence_type?: string;
          starts_at_local?: string;
          starts_on?: string;
          updated_at?: string;
          venue_id?: string | null;
          weekday?: number;
        };
        Relationships: [
          {
            foreignKeyName: "group_schedules_group_id_fkey";
            columns: ["group_id"];
            isOneToOne: false;
            referencedRelation: "groups";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "group_schedules_group_id_venue_id_fkey";
            columns: ["group_id", "venue_id"];
            isOneToOne: false;
            referencedRelation: "venues";
            referencedColumns: ["group_id", "id"];
          },
        ];
      };
      groups: {
        Row: {
          created_at: string;
          created_by: string;
          deleted_at: string | null;
          description: string | null;
          id: string;
          logo_url: string | null;
          name: string;
          primary_venue_id: string | null;
          slug: string;
          timezone: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          created_by?: string;
          deleted_at?: string | null;
          description?: string | null;
          id?: string;
          logo_url?: string | null;
          name: string;
          primary_venue_id?: string | null;
          slug: string;
          timezone?: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          created_by?: string;
          deleted_at?: string | null;
          description?: string | null;
          id?: string;
          logo_url?: string | null;
          name?: string;
          primary_venue_id?: string | null;
          slug?: string;
          timezone?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "groups_primary_venue_fkey";
            columns: ["id", "primary_venue_id"];
            isOneToOne: false;
            referencedRelation: "venues";
            referencedColumns: ["group_id", "id"];
          },
        ];
      };
      match_attendance: {
        Row: {
          created_at: string;
          group_id: string;
          id: string;
          match_id: string;
          player_id: string;
          status: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          group_id: string;
          id?: string;
          match_id: string;
          player_id: string;
          status: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          group_id?: string;
          id?: string;
          match_id?: string;
          player_id?: string;
          status?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "match_attendance_group_id_fkey";
            columns: ["group_id"];
            isOneToOne: false;
            referencedRelation: "groups";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "match_attendance_group_id_match_id_fkey";
            columns: ["group_id", "match_id"];
            isOneToOne: false;
            referencedRelation: "matches";
            referencedColumns: ["group_id", "id"];
          },
          {
            foreignKeyName: "match_attendance_group_id_player_id_fkey";
            columns: ["group_id", "player_id"];
            isOneToOne: false;
            referencedRelation: "group_members";
            referencedColumns: ["group_id", "player_id"];
          },
        ];
      };
      matches: {
        Row: {
          capacity: number;
          created_at: string;
          created_by: string;
          deleted_at: string | null;
          ends_at: string;
          group_id: string;
          id: string;
          starts_at: string;
          status: string;
          title: string;
          updated_at: string;
          venue_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          capacity: number;
          created_at?: string;
          created_by?: string;
          deleted_at?: string | null;
          ends_at: string;
          group_id: string;
          id?: string;
          starts_at: string;
          status?: string;
          title: string;
          updated_at?: string;
          venue_id?: string | null;
        };
        Update: {
          capacity?: number;
          created_at?: string;
          created_by?: string;
          deleted_at?: string | null;
          ends_at?: string;
          group_id?: string;
          id?: string;
          starts_at?: string;
          status?: string;
          title?: string;
          updated_at?: string;
          venue_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "matches_group_id_fkey";
            columns: ["group_id"];
            isOneToOne: false;
            referencedRelation: "groups";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "matches_group_id_venue_id_fkey";
            columns: ["group_id", "venue_id"];
            isOneToOne: false;
            referencedRelation: "venues";
            referencedColumns: ["group_id", "id"];
          },
        ];
      };
      member_billing_terms: {
        Row: {
          billing_type: string;
          created_at: string;
          effective_from: string;
          effective_until: string | null;
          group_id: string;
          id: string;
          participation_period_id: string | null;
          player_id: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          billing_type: string;
          created_at?: string;
          effective_from: string;
          effective_until?: string | null;
          group_id: string;
          id?: string;
          participation_period_id?: string | null;
          player_id: string;
          updated_at?: string;
        };
        Update: {
          billing_type?: string;
          created_at?: string;
          effective_from?: string;
          effective_until?: string | null;
          group_id?: string;
          id?: string;
          participation_period_id?: string | null;
          player_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "member_billing_period_fk";
            columns: ["group_id", "player_id", "participation_period_id"];
            isOneToOne: false;
            referencedRelation: "member_participation_periods";
            referencedColumns: ["group_id", "player_id", "id"];
          },
          {
            foreignKeyName: "member_billing_terms_group_id_fkey";
            columns: ["group_id"];
            isOneToOne: false;
            referencedRelation: "groups";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "member_billing_terms_group_id_player_id_fkey";
            columns: ["group_id", "player_id"];
            isOneToOne: false;
            referencedRelation: "group_members";
            referencedColumns: ["group_id", "player_id"];
          },
        ];
      };
      member_participation_periods: {
        Row: {
          end_reason: string | null;
          ended_at: string | null;
          ended_by: string | null;
          group_id: string;
          id: string;
          member_id: string;
          player_id: string;
          source: string;
          started_at: string;
          started_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          end_reason?: string | null;
          ended_at?: string | null;
          ended_by?: string | null;
          group_id: string;
          id?: string;
          member_id: string;
          player_id: string;
          source: string;
          started_at: string;
          started_by?: string | null;
        };
        Update: {
          end_reason?: string | null;
          ended_at?: string | null;
          ended_by?: string | null;
          group_id?: string;
          id?: string;
          member_id?: string;
          player_id?: string;
          source?: string;
          started_at?: string;
          started_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "member_participation_periods_group_id_member_id_player_id_fkey";
            columns: ["group_id", "member_id", "player_id"];
            isOneToOne: false;
            referencedRelation: "group_members";
            referencedColumns: ["group_id", "id", "player_id"];
          },
        ];
      };
      players: {
        Row: {
          avatar_url: string | null;
          created_at: string;
          created_by: string;
          deleted_at: string | null;
          id: string;
          name: string;
          nickname: string | null;
          origin_group_id: string | null;
          preferred_position: string | null;
          updated_at: string;
          user_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          avatar_url?: string | null;
          created_at?: string;
          created_by?: string;
          deleted_at?: string | null;
          id?: string;
          name: string;
          nickname?: string | null;
          origin_group_id?: string | null;
          preferred_position?: string | null;
          updated_at?: string;
          user_id?: string | null;
        };
        Update: {
          avatar_url?: string | null;
          created_at?: string;
          created_by?: string;
          deleted_at?: string | null;
          id?: string;
          name?: string;
          nickname?: string | null;
          origin_group_id?: string | null;
          preferred_position?: string | null;
          updated_at?: string;
          user_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "players_origin_group_fk";
            columns: ["origin_group_id"];
            isOneToOne: false;
            referencedRelation: "groups";
            referencedColumns: ["id"];
          },
        ];
      };
      profiles: {
        Row: {
          avatar_url: string | null;
          created_at: string;
          display_name: string;
          id: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          avatar_url?: string | null;
          created_at?: string;
          display_name: string;
          id?: string;
          updated_at?: string;
        };
        Update: {
          avatar_url?: string | null;
          created_at?: string;
          display_name?: string;
          id?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      venues: {
        Row: {
          address: string | null;
          city: string | null;
          complement: string | null;
          created_at: string;
          deleted_at: string | null;
          external_place_id: string | null;
          group_id: string;
          id: string;
          latitude: number | null;
          location_provider: string | null;
          longitude: number | null;
          name: string;
          neighborhood: string | null;
          postal_code: string | null;
          state: string | null;
          street: string | null;
          street_number: string | null;
          superseded_at: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          address?: string | null;
          city?: string | null;
          complement?: string | null;
          created_at?: string;
          deleted_at?: string | null;
          external_place_id?: string | null;
          group_id: string;
          id?: string;
          latitude?: number | null;
          location_provider?: string | null;
          longitude?: number | null;
          name: string;
          neighborhood?: string | null;
          postal_code?: string | null;
          state?: string | null;
          street?: string | null;
          street_number?: string | null;
          superseded_at?: string | null;
          updated_at?: string;
        };
        Update: {
          address?: string | null;
          city?: string | null;
          complement?: string | null;
          created_at?: string;
          deleted_at?: string | null;
          external_place_id?: string | null;
          group_id?: string;
          id?: string;
          latitude?: number | null;
          location_provider?: string | null;
          longitude?: number | null;
          name?: string;
          neighborhood?: string | null;
          postal_code?: string | null;
          state?: string | null;
          street?: string | null;
          street_number?: string | null;
          superseded_at?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "venues_group_id_fkey";
            columns: ["group_id"];
            isOneToOne: false;
            referencedRelation: "groups";
            referencedColumns: ["id"];
          },
        ];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      add_guest: {
        Args: { p_group_id: string; p_name: string; p_nickname?: string };
        Returns: string;
      };
      add_guest_once: {
        Args: {
          p_group_id: string;
          p_name: string;
          p_nickname: string;
          p_position: string;
          p_request_id: string;
        };
        Returns: string;
      };
      create_group: {
        Args: {
          p_description?: string;
          p_logo_url?: string;
          p_name: string;
          p_slug: string;
          p_timezone?: string;
        };
        Returns: string;
      };
      create_group_once: {
        Args: {
          p_description: string;
          p_name: string;
          p_request_id: string;
          p_slug: string;
          p_timezone: string;
        };
        Returns: string;
      };
      create_invitation: {
        Args: {
          p_expires_at: string;
          p_group_id: string;
          p_max_uses?: number;
          p_role: string;
          p_token_hash: string;
        };
        Returns: string;
      };
      ensure_my_identity: { Args: { p_display_name: string }; Returns: string };
      list_invitations: {
        Args: { p_group_id: string };
        Returns: {
          created_at: string;
          expires_at: string;
          id: string;
          max_uses: number;
          revoked_at: string;
          role: string;
          uses_count: number;
        }[];
      };
      list_member_profiles: {
        Args: {
          p_group_id: string;
          p_limit?: number;
          p_offset?: number;
          p_status?: string;
        };
        Returns: {
          avatar_url: string;
          member_id: string;
          name: string;
          nickname: string;
          role: string;
          status: string;
        }[];
      };
      member_command: {
        Args: {
          p_group_id?: string;
          p_operation: string;
          p_payload?: Json;
          p_request_id?: string;
        };
        Returns: Json;
      };
      revoke_invitation: {
        Args: { p_group_id: string; p_invitation_id: string };
        Returns: undefined;
      };
      save_group_primary_venue: {
        Args: {
          p_city: string;
          p_complement?: string;
          p_expected_primary_venue_id?: string;
          p_expected_venue_updated_at?: string;
          p_external_place_id?: string;
          p_group_id: string;
          p_latitude?: number;
          p_location_provider?: string;
          p_longitude?: number;
          p_name: string;
          p_neighborhood: string;
          p_postal_code: string;
          p_state: string;
          p_street: string;
          p_street_number: string;
          p_venue_id?: string;
        };
        Returns: string;
      };
      save_my_identity: {
        Args: {
          p_display_name: string;
          p_name: string;
          p_nickname: string;
          p_position: string;
        };
        Returns: undefined;
      };
      set_member_role: {
        Args: { p_group_id: string; p_member_id: string; p_role: string };
        Returns: undefined;
      };
      set_member_status: {
        Args: { p_group_id: string; p_member_id: string; p_status: string };
        Returns: undefined;
      };
      sport_command: {
        Args: {
          p_group_id?: string;
          p_match_id?: string;
          p_operation: string;
          p_payload?: Json;
          p_request_id?: string;
        };
        Returns: Json;
      };
      transfer_ownership: {
        Args: { p_group_id: string; p_member_id: string };
        Returns: undefined;
      };
    };
    Enums: {
      [_ in never]: never;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">;

type DefaultSchema = DatabaseWithoutInternals[Extract<
  keyof Database,
  "public"
>];

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R;
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R;
      }
      ? R
      : never
    : never;

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I;
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I;
      }
      ? I
      : never
    : never;

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U;
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U;
      }
      ? U
      : never
    : never;

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    keyof DefaultSchema["Enums"] | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never;

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
  public: {
    Enums: {},
  },
} as const;
