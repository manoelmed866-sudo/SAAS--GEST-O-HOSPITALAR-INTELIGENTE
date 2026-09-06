export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  public: {
    Tables: {
      administrative_audit_events: {
        Row: {
          actor_profile_id: string
          created_at: string
          event_type: string
          hospital_id: string
          id: string
          new_status: string
          organization_id: string
          previous_status: string
          target_hospital_membership_id: string
          target_role_id: number | null
        }
        Insert: {
          actor_profile_id: string
          created_at?: string
          event_type: string
          hospital_id: string
          id?: string
          new_status: string
          organization_id: string
          previous_status: string
          target_hospital_membership_id: string
          target_role_id?: number | null
        }
        Update: {
          actor_profile_id?: string
          created_at?: string
          event_type?: string
          hospital_id?: string
          id?: string
          new_status?: string
          organization_id?: string
          previous_status?: string
          target_hospital_membership_id?: string
          target_role_id?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "administrative_audit_events_actor_profile_id_fkey"
            columns: ["actor_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "administrative_audit_events_hospital_id_fkey"
            columns: ["hospital_id"]
            isOneToOne: false
            referencedRelation: "hospitals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "administrative_audit_events_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "administrative_audit_events_target_hospital_membership_id_fkey"
            columns: ["target_hospital_membership_id"]
            isOneToOne: false
            referencedRelation: "hospital_memberships"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "administrative_audit_events_target_role_id_fkey"
            columns: ["target_role_id"]
            isOneToOne: false
            referencedRelation: "roles"
            referencedColumns: ["id"]
          },
        ]
      }
      bed_occupancies: {
        Row: {
          assigned_by: string | null
          bed_id: string
          created_at: string
          ended_at: string | null
          ended_by: string | null
          episode_id: string
          hospital_id: string
          id: string
          management_ref: string
          organization_id: string
          started_at: string
          updated_at: string
        }
        Insert: {
          assigned_by?: string | null
          bed_id: string
          created_at?: string
          ended_at?: string | null
          ended_by?: string | null
          episode_id: string
          hospital_id: string
          id?: string
          management_ref?: string
          organization_id: string
          started_at?: string
          updated_at?: string
        }
        Update: {
          assigned_by?: string | null
          bed_id?: string
          created_at?: string
          ended_at?: string | null
          ended_by?: string | null
          episode_id?: string
          hospital_id?: string
          id?: string
          management_ref?: string
          organization_id?: string
          started_at?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "bed_occupancies_assigned_by_fkey"
            columns: ["assigned_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bed_occupancies_bed_hospital_fk"
            columns: ["bed_id", "hospital_id"]
            isOneToOne: false
            referencedRelation: "hospital_beds"
            referencedColumns: ["id", "hospital_id"]
          },
          {
            foreignKeyName: "bed_occupancies_ended_by_fkey"
            columns: ["ended_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bed_occupancies_episode_hospital_fk"
            columns: ["episode_id", "hospital_id"]
            isOneToOne: false
            referencedRelation: "care_episodes"
            referencedColumns: ["id", "hospital_id"]
          },
          {
            foreignKeyName: "bed_occupancies_hospital_organization_fk"
            columns: ["hospital_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "hospitals"
            referencedColumns: ["id", "organization_id"]
          },
        ]
      }
      care_episodes: {
        Row: {
          closed_at: string | null
          closed_by: string | null
          created_at: string
          hospital_id: string
          id: string
          management_ref: string
          opened_at: string
          opened_by: string | null
          organization_id: string
          patient_id: string
          status: string
          updated_at: string
        }
        Insert: {
          closed_at?: string | null
          closed_by?: string | null
          created_at?: string
          hospital_id: string
          id?: string
          management_ref?: string
          opened_at?: string
          opened_by?: string | null
          organization_id: string
          patient_id: string
          status?: string
          updated_at?: string
        }
        Update: {
          closed_at?: string | null
          closed_by?: string | null
          created_at?: string
          hospital_id?: string
          id?: string
          management_ref?: string
          opened_at?: string
          opened_by?: string | null
          organization_id?: string
          patient_id?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "care_episodes_closed_by_fkey"
            columns: ["closed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "care_episodes_hospital_organization_fk"
            columns: ["hospital_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "hospitals"
            referencedColumns: ["id", "organization_id"]
          },
          {
            foreignKeyName: "care_episodes_opened_by_fkey"
            columns: ["opened_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "care_episodes_patient_hospital_fk"
            columns: ["patient_id", "hospital_id"]
            isOneToOne: false
            referencedRelation: "hospital_patients"
            referencedColumns: ["id", "hospital_id"]
          },
        ]
      }
      clinical_note_addenda: {
        Row: {
          clinical_note_id: string
          content: string
          created_at: string
          created_by: string | null
          episode_id: string
          hospital_id: string
          id: string
          management_ref: string
          organization_id: string
          patient_id: string
        }
        Insert: {
          clinical_note_id: string
          content: string
          created_at?: string
          created_by?: string | null
          episode_id: string
          hospital_id: string
          id?: string
          management_ref?: string
          organization_id: string
          patient_id: string
        }
        Update: {
          clinical_note_id?: string
          content?: string
          created_at?: string
          created_by?: string | null
          episode_id?: string
          hospital_id?: string
          id?: string
          management_ref?: string
          organization_id?: string
          patient_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "clinical_note_addenda_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "clinical_note_addenda_hospital_organization_fk"
            columns: ["hospital_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "hospitals"
            referencedColumns: ["id", "organization_id"]
          },
          {
            foreignKeyName: "clinical_note_addenda_note_patient_episode_hospital_fk"
            columns: [
              "clinical_note_id",
              "patient_id",
              "episode_id",
              "hospital_id",
            ]
            isOneToOne: false
            referencedRelation: "clinical_notes"
            referencedColumns: ["id", "patient_id", "episode_id", "hospital_id"]
          },
        ]
      }
      clinical_notes: {
        Row: {
          assessment: string | null
          content: string | null
          created_at: string
          created_by: string | null
          discipline: string
          episode_id: string
          finalized_at: string | null
          finalized_by: string | null
          format: string
          hospital_id: string
          id: string
          management_ref: string
          note_kind: string
          objective: string | null
          organization_id: string
          patient_id: string
          plan: string | null
          status: string
          subjective: string | null
          updated_at: string
        }
        Insert: {
          assessment?: string | null
          content?: string | null
          created_at?: string
          created_by?: string | null
          discipline: string
          episode_id: string
          finalized_at?: string | null
          finalized_by?: string | null
          format: string
          hospital_id: string
          id?: string
          management_ref?: string
          note_kind: string
          objective?: string | null
          organization_id: string
          patient_id: string
          plan?: string | null
          status?: string
          subjective?: string | null
          updated_at?: string
        }
        Update: {
          assessment?: string | null
          content?: string | null
          created_at?: string
          created_by?: string | null
          discipline?: string
          episode_id?: string
          finalized_at?: string | null
          finalized_by?: string | null
          format?: string
          hospital_id?: string
          id?: string
          management_ref?: string
          note_kind?: string
          objective?: string | null
          organization_id?: string
          patient_id?: string
          plan?: string | null
          status?: string
          subjective?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "clinical_notes_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "clinical_notes_episode_patient_hospital_fk"
            columns: ["episode_id", "patient_id", "hospital_id"]
            isOneToOne: false
            referencedRelation: "care_episodes"
            referencedColumns: ["id", "patient_id", "hospital_id"]
          },
          {
            foreignKeyName: "clinical_notes_finalized_by_fkey"
            columns: ["finalized_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "clinical_notes_hospital_organization_fk"
            columns: ["hospital_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "hospitals"
            referencedColumns: ["id", "organization_id"]
          },
        ]
      }
      communication_channels: {
        Row: {
          code: string
          created_at: string
          created_by: string | null
          description: string | null
          display_name: string
          hospital_id: string
          id: string
          management_ref: string
          medium: string
          organization_id: string
          status: string
          updated_at: string
        }
        Insert: {
          code: string
          created_at?: string
          created_by?: string | null
          description?: string | null
          display_name: string
          hospital_id: string
          id?: string
          management_ref?: string
          medium: string
          organization_id: string
          status?: string
          updated_at?: string
        }
        Update: {
          code?: string
          created_at?: string
          created_by?: string | null
          description?: string | null
          display_name?: string
          hospital_id?: string
          id?: string
          management_ref?: string
          medium?: string
          organization_id?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "communication_channels_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "communication_channels_hospital_organization_fk"
            columns: ["hospital_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "hospitals"
            referencedColumns: ["id", "organization_id"]
          },
        ]
      }
      external_facilities: {
        Row: {
          code: string
          created_at: string
          created_by: string | null
          display_name: string
          facility_kind: string
          hospital_id: string
          id: string
          locality: string | null
          management_ref: string
          organization_id: string
          status: string
          updated_at: string
        }
        Insert: {
          code: string
          created_at?: string
          created_by?: string | null
          display_name: string
          facility_kind: string
          hospital_id: string
          id?: string
          locality?: string | null
          management_ref?: string
          organization_id: string
          status?: string
          updated_at?: string
        }
        Update: {
          code?: string
          created_at?: string
          created_by?: string | null
          display_name?: string
          facility_kind?: string
          hospital_id?: string
          id?: string
          locality?: string | null
          management_ref?: string
          organization_id?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "external_facilities_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "external_facilities_hospital_organization_fk"
            columns: ["hospital_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "hospitals"
            referencedColumns: ["id", "organization_id"]
          },
        ]
      }
      hospital_beds: {
        Row: {
          code: string
          created_at: string
          created_by: string | null
          display_name: string
          hospital_id: string
          id: string
          management_ref: string
          organization_id: string
          sector_id: string
          status: string
          updated_at: string
        }
        Insert: {
          code: string
          created_at?: string
          created_by?: string | null
          display_name: string
          hospital_id: string
          id?: string
          management_ref?: string
          organization_id: string
          sector_id: string
          status?: string
          updated_at?: string
        }
        Update: {
          code?: string
          created_at?: string
          created_by?: string | null
          display_name?: string
          hospital_id?: string
          id?: string
          management_ref?: string
          organization_id?: string
          sector_id?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "hospital_beds_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hospital_beds_hospital_organization_fk"
            columns: ["hospital_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "hospitals"
            referencedColumns: ["id", "organization_id"]
          },
          {
            foreignKeyName: "hospital_beds_sector_hospital_fk"
            columns: ["sector_id", "hospital_id"]
            isOneToOne: false
            referencedRelation: "hospital_sectors"
            referencedColumns: ["id", "hospital_id"]
          },
        ]
      }
      hospital_membership_roles: {
        Row: {
          created_at: string
          granted_by: string | null
          hospital_membership_id: string
          id: string
          revoked_at: string | null
          role_id: number
          role_scope: string
          status: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          granted_by?: string | null
          hospital_membership_id: string
          id?: string
          revoked_at?: string | null
          role_id: number
          role_scope?: string
          status?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          granted_by?: string | null
          hospital_membership_id?: string
          id?: string
          revoked_at?: string | null
          role_id?: number
          role_scope?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "hospital_membership_roles_granted_by_fkey"
            columns: ["granted_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hospital_membership_roles_hospital_membership_id_fkey"
            columns: ["hospital_membership_id"]
            isOneToOne: false
            referencedRelation: "hospital_memberships"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hospital_membership_roles_role_scope_fk"
            columns: ["role_id", "role_scope"]
            isOneToOne: false
            referencedRelation: "roles"
            referencedColumns: ["id", "scope"]
          },
        ]
      }
      hospital_memberships: {
        Row: {
          created_at: string
          created_by: string | null
          hospital_id: string
          id: string
          management_ref: string
          organization_id: string
          organization_membership_id: string
          status: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          hospital_id: string
          id?: string
          management_ref?: string
          organization_id: string
          organization_membership_id: string
          status?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          hospital_id?: string
          id?: string
          management_ref?: string
          organization_id?: string
          organization_membership_id?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "hospital_memberships_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hospital_memberships_hospital_organization_fk"
            columns: ["hospital_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "hospitals"
            referencedColumns: ["id", "organization_id"]
          },
          {
            foreignKeyName: "hospital_memberships_org_membership_organization_fk"
            columns: ["organization_membership_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "organization_memberships"
            referencedColumns: ["id", "organization_id"]
          },
        ]
      }
      hospital_patients: {
        Row: {
          birth_date: string | null
          created_at: string
          created_by: string | null
          full_name: string
          hospital_id: string
          id: string
          local_record_number: string | null
          management_ref: string
          organization_id: string
          preferred_name: string | null
          updated_at: string
        }
        Insert: {
          birth_date?: string | null
          created_at?: string
          created_by?: string | null
          full_name: string
          hospital_id: string
          id?: string
          local_record_number?: string | null
          management_ref?: string
          organization_id: string
          preferred_name?: string | null
          updated_at?: string
        }
        Update: {
          birth_date?: string | null
          created_at?: string
          created_by?: string | null
          full_name?: string
          hospital_id?: string
          id?: string
          local_record_number?: string | null
          management_ref?: string
          organization_id?: string
          preferred_name?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "hospital_patients_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hospital_patients_hospital_organization_fk"
            columns: ["hospital_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "hospitals"
            referencedColumns: ["id", "organization_id"]
          },
        ]
      }
      hospital_resources: {
        Row: {
          code: string
          created_at: string
          created_by: string | null
          description: string | null
          display_name: string
          hospital_id: string
          id: string
          management_ref: string
          organization_id: string
          status: string
          updated_at: string
        }
        Insert: {
          code: string
          created_at?: string
          created_by?: string | null
          description?: string | null
          display_name: string
          hospital_id: string
          id?: string
          management_ref?: string
          organization_id: string
          status?: string
          updated_at?: string
        }
        Update: {
          code?: string
          created_at?: string
          created_by?: string | null
          description?: string | null
          display_name?: string
          hospital_id?: string
          id?: string
          management_ref?: string
          organization_id?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "hospital_resources_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hospital_resources_hospital_organization_fk"
            columns: ["hospital_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "hospitals"
            referencedColumns: ["id", "organization_id"]
          },
        ]
      }
      hospital_sectors: {
        Row: {
          code: string
          created_at: string
          created_by: string | null
          display_name: string
          hospital_id: string
          id: string
          management_ref: string
          organization_id: string
          status: string
          unit_id: string
          updated_at: string
        }
        Insert: {
          code: string
          created_at?: string
          created_by?: string | null
          display_name: string
          hospital_id: string
          id?: string
          management_ref?: string
          organization_id: string
          status?: string
          unit_id: string
          updated_at?: string
        }
        Update: {
          code?: string
          created_at?: string
          created_by?: string | null
          display_name?: string
          hospital_id?: string
          id?: string
          management_ref?: string
          organization_id?: string
          status?: string
          unit_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "hospital_sectors_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hospital_sectors_hospital_organization_fk"
            columns: ["hospital_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "hospitals"
            referencedColumns: ["id", "organization_id"]
          },
          {
            foreignKeyName: "hospital_sectors_unit_hospital_fk"
            columns: ["unit_id", "hospital_id"]
            isOneToOne: false
            referencedRelation: "hospital_units"
            referencedColumns: ["id", "hospital_id"]
          },
        ]
      }
      hospital_units: {
        Row: {
          code: string
          created_at: string
          created_by: string | null
          display_name: string
          hospital_id: string
          id: string
          management_ref: string
          organization_id: string
          status: string
          updated_at: string
        }
        Insert: {
          code: string
          created_at?: string
          created_by?: string | null
          display_name: string
          hospital_id: string
          id?: string
          management_ref?: string
          organization_id: string
          status?: string
          updated_at?: string
        }
        Update: {
          code?: string
          created_at?: string
          created_by?: string | null
          display_name?: string
          hospital_id?: string
          id?: string
          management_ref?: string
          organization_id?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "hospital_units_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hospital_units_hospital_organization_fk"
            columns: ["hospital_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "hospitals"
            referencedColumns: ["id", "organization_id"]
          },
        ]
      }
      hospitals: {
        Row: {
          code: string
          created_at: string
          created_by: string | null
          display_name: string
          id: string
          organization_id: string
          status: string
          updated_at: string
        }
        Insert: {
          code: string
          created_at?: string
          created_by?: string | null
          display_name: string
          id?: string
          organization_id: string
          status?: string
          updated_at?: string
        }
        Update: {
          code?: string
          created_at?: string
          created_by?: string | null
          display_name?: string
          id?: string
          organization_id?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "hospitals_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hospitals_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      laboratory_order_items: {
        Row: {
          created_at: string
          exam_name: string
          hospital_id: string
          id: string
          local_code: string | null
          management_ref: string
          order_id: string
          organization_id: string
          specimen_type: string | null
        }
        Insert: {
          created_at?: string
          exam_name: string
          hospital_id: string
          id?: string
          local_code?: string | null
          management_ref?: string
          order_id: string
          organization_id: string
          specimen_type?: string | null
        }
        Update: {
          created_at?: string
          exam_name?: string
          hospital_id?: string
          id?: string
          local_code?: string | null
          management_ref?: string
          order_id?: string
          organization_id?: string
          specimen_type?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "laboratory_order_items_order_hospital_organization_fk"
            columns: ["order_id", "hospital_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "laboratory_orders"
            referencedColumns: ["id", "hospital_id", "organization_id"]
          },
        ]
      }
      laboratory_orders: {
        Row: {
          collected_at: string | null
          collected_by: string | null
          created_at: string
          episode_id: string
          hospital_id: string
          id: string
          management_ref: string
          organization_id: string
          patient_id: string
          requested_at: string
          requested_by: string | null
          status: string
        }
        Insert: {
          collected_at?: string | null
          collected_by?: string | null
          created_at?: string
          episode_id: string
          hospital_id: string
          id?: string
          management_ref?: string
          organization_id: string
          patient_id: string
          requested_at?: string
          requested_by?: string | null
          status?: string
        }
        Update: {
          collected_at?: string | null
          collected_by?: string | null
          created_at?: string
          episode_id?: string
          hospital_id?: string
          id?: string
          management_ref?: string
          organization_id?: string
          patient_id?: string
          requested_at?: string
          requested_by?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "laboratory_orders_collected_by_fkey"
            columns: ["collected_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "laboratory_orders_episode_patient_hospital_fk"
            columns: ["episode_id", "patient_id", "hospital_id"]
            isOneToOne: false
            referencedRelation: "care_episodes"
            referencedColumns: ["id", "patient_id", "hospital_id"]
          },
          {
            foreignKeyName: "laboratory_orders_hospital_organization_fk"
            columns: ["hospital_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "hospitals"
            referencedColumns: ["id", "organization_id"]
          },
          {
            foreignKeyName: "laboratory_orders_requested_by_fkey"
            columns: ["requested_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      laboratory_result_components: {
        Row: {
          component_name: string
          created_at: string
          hospital_id: string
          id: string
          local_code: string | null
          management_ref: string
          numeric_value: number | null
          order_id: string
          order_item_id: string
          organization_id: string
          reference_range_text: string | null
          result_id: string
          result_type: string
          sort_order: number
          source_flag: string | null
          text_value: string | null
          unit: string | null
        }
        Insert: {
          component_name: string
          created_at?: string
          hospital_id: string
          id?: string
          local_code?: string | null
          management_ref?: string
          numeric_value?: number | null
          order_id: string
          order_item_id: string
          organization_id: string
          reference_range_text?: string | null
          result_id: string
          result_type: string
          sort_order?: number
          source_flag?: string | null
          text_value?: string | null
          unit?: string | null
        }
        Update: {
          component_name?: string
          created_at?: string
          hospital_id?: string
          id?: string
          local_code?: string | null
          management_ref?: string
          numeric_value?: number | null
          order_id?: string
          order_item_id?: string
          organization_id?: string
          reference_range_text?: string | null
          result_id?: string
          result_type?: string
          sort_order?: number
          source_flag?: string | null
          text_value?: string | null
          unit?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "laboratory_result_components_hospital_organization_fk"
            columns: ["hospital_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "hospitals"
            referencedColumns: ["id", "organization_id"]
          },
          {
            foreignKeyName: "laboratory_result_components_result_chain_fk"
            columns: [
              "result_id",
              "order_item_id",
              "order_id",
              "hospital_id",
              "organization_id",
            ]
            isOneToOne: false
            referencedRelation: "laboratory_results"
            referencedColumns: [
              "id",
              "order_item_id",
              "order_id",
              "hospital_id",
              "organization_id",
            ]
          },
        ]
      }
      laboratory_results: {
        Row: {
          corrects_result_id: string | null
          created_at: string
          episode_id: string
          hospital_id: string
          id: string
          management_ref: string
          numeric_value: number | null
          order_id: string
          order_item_id: string
          organization_id: string
          patient_id: string
          reference_range_text: string | null
          reported_by: string | null
          result_type: string | null
          resulted_at: string
          source_flag: string | null
          status: string
          supersedes_result_id: string | null
          supersession_reason: string | null
          text_value: string | null
          unit: string | null
        }
        Insert: {
          corrects_result_id?: string | null
          created_at?: string
          episode_id: string
          hospital_id: string
          id?: string
          management_ref?: string
          numeric_value?: number | null
          order_id: string
          order_item_id: string
          organization_id: string
          patient_id: string
          reference_range_text?: string | null
          reported_by?: string | null
          result_type?: string | null
          resulted_at?: string
          source_flag?: string | null
          status?: string
          supersedes_result_id?: string | null
          supersession_reason?: string | null
          text_value?: string | null
          unit?: string | null
        }
        Update: {
          corrects_result_id?: string | null
          created_at?: string
          episode_id?: string
          hospital_id?: string
          id?: string
          management_ref?: string
          numeric_value?: number | null
          order_id?: string
          order_item_id?: string
          organization_id?: string
          patient_id?: string
          reference_range_text?: string | null
          reported_by?: string | null
          result_type?: string | null
          resulted_at?: string
          source_flag?: string | null
          status?: string
          supersedes_result_id?: string | null
          supersession_reason?: string | null
          text_value?: string | null
          unit?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "laboratory_results_corrects_result_item_patient_episode_hospita"
            columns: [
              "corrects_result_id",
              "order_item_id",
              "patient_id",
              "episode_id",
              "hospital_id",
              "organization_id",
            ]
            isOneToOne: false
            referencedRelation: "laboratory_results"
            referencedColumns: [
              "id",
              "order_item_id",
              "patient_id",
              "episode_id",
              "hospital_id",
              "organization_id",
            ]
          },
          {
            foreignKeyName: "laboratory_results_hospital_organization_fk"
            columns: ["hospital_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "hospitals"
            referencedColumns: ["id", "organization_id"]
          },
          {
            foreignKeyName: "laboratory_results_item_order_hospital_org_fk"
            columns: [
              "order_item_id",
              "order_id",
              "hospital_id",
              "organization_id",
            ]
            isOneToOne: false
            referencedRelation: "laboratory_order_items"
            referencedColumns: [
              "id",
              "order_id",
              "hospital_id",
              "organization_id",
            ]
          },
          {
            foreignKeyName: "laboratory_results_order_patient_episode_hospital_org_fk"
            columns: [
              "order_id",
              "patient_id",
              "episode_id",
              "hospital_id",
              "organization_id",
            ]
            isOneToOne: false
            referencedRelation: "laboratory_orders"
            referencedColumns: [
              "id",
              "patient_id",
              "episode_id",
              "hospital_id",
              "organization_id",
            ]
          },
          {
            foreignKeyName: "laboratory_results_reported_by_fkey"
            columns: ["reported_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "laboratory_results_supersedes_item_patient_episode_hospital_org"
            columns: [
              "supersedes_result_id",
              "order_item_id",
              "patient_id",
              "episode_id",
              "hospital_id",
              "organization_id",
            ]
            isOneToOne: false
            referencedRelation: "laboratory_results"
            referencedColumns: [
              "id",
              "order_item_id",
              "patient_id",
              "episode_id",
              "hospital_id",
              "organization_id",
            ]
          },
        ]
      }
      organization_membership_roles: {
        Row: {
          created_at: string
          granted_by: string | null
          id: string
          organization_membership_id: string
          revoked_at: string | null
          role_id: number
          role_scope: string
          status: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          granted_by?: string | null
          id?: string
          organization_membership_id: string
          revoked_at?: string | null
          role_id: number
          role_scope?: string
          status?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          granted_by?: string | null
          id?: string
          organization_membership_id?: string
          revoked_at?: string | null
          role_id?: number
          role_scope?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "organization_membership_roles_granted_by_fkey"
            columns: ["granted_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "organization_membership_roles_organization_membership_id_fkey"
            columns: ["organization_membership_id"]
            isOneToOne: false
            referencedRelation: "organization_memberships"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "organization_membership_roles_role_scope_fk"
            columns: ["role_id", "role_scope"]
            isOneToOne: false
            referencedRelation: "roles"
            referencedColumns: ["id", "scope"]
          },
        ]
      }
      organization_memberships: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          organization_id: string
          status: string
          updated_at: string
          user_id: string
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          organization_id: string
          status?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          organization_id?: string
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "organization_memberships_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "organization_memberships_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "organization_memberships_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      organizations: {
        Row: {
          code: string
          created_at: string
          created_by: string | null
          display_name: string
          id: string
          legal_name: string | null
          status: string
          updated_at: string
        }
        Insert: {
          code: string
          created_at?: string
          created_by?: string | null
          display_name: string
          id?: string
          legal_name?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          code?: string
          created_at?: string
          created_by?: string | null
          display_name?: string
          id?: string
          legal_name?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "organizations_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      permissions: {
        Row: {
          code: string
          created_at: string
          description: string | null
          id: number
          scope: string
        }
        Insert: {
          code: string
          created_at?: string
          description?: string | null
          id?: never
          scope: string
        }
        Update: {
          code?: string
          created_at?: string
          description?: string | null
          id?: never
          scope?: string
        }
        Relationships: []
      }
      platform_role_assignments: {
        Row: {
          created_at: string
          granted_by: string | null
          id: string
          revoked_at: string | null
          role_id: number
          role_scope: string
          status: string
          updated_at: string
          user_id: string
        }
        Insert: {
          created_at?: string
          granted_by?: string | null
          id?: string
          revoked_at?: string | null
          role_id: number
          role_scope?: string
          status?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          granted_by?: string | null
          id?: string
          revoked_at?: string | null
          role_id?: number
          role_scope?: string
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "platform_role_assignments_granted_by_fkey"
            columns: ["granted_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "platform_role_assignments_role_scope_fk"
            columns: ["role_id", "role_scope"]
            isOneToOne: false
            referencedRelation: "roles"
            referencedColumns: ["id", "scope"]
          },
          {
            foreignKeyName: "platform_role_assignments_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          created_at: string
          display_name: string
          id: string
          status: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          display_name: string
          id: string
          status?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          display_name?: string
          id?: string
          status?: string
          updated_at?: string
        }
        Relationships: []
      }
      referral_pathways: {
        Row: {
          channel_id: string
          code: string
          created_at: string
          created_by: string | null
          direction: string
          display_name: string
          facility_id: string
          flow_kind: string
          hospital_id: string
          id: string
          management_ref: string
          organization_id: string
          status: string
          updated_at: string
        }
        Insert: {
          channel_id: string
          code: string
          created_at?: string
          created_by?: string | null
          direction: string
          display_name: string
          facility_id: string
          flow_kind: string
          hospital_id: string
          id?: string
          management_ref?: string
          organization_id: string
          status?: string
          updated_at?: string
        }
        Update: {
          channel_id?: string
          code?: string
          created_at?: string
          created_by?: string | null
          direction?: string
          display_name?: string
          facility_id?: string
          flow_kind?: string
          hospital_id?: string
          id?: string
          management_ref?: string
          organization_id?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "referral_pathways_channel_hospital_fk"
            columns: ["channel_id", "hospital_id"]
            isOneToOne: false
            referencedRelation: "communication_channels"
            referencedColumns: ["id", "hospital_id"]
          },
          {
            foreignKeyName: "referral_pathways_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "referral_pathways_facility_hospital_fk"
            columns: ["facility_id", "hospital_id"]
            isOneToOne: false
            referencedRelation: "external_facilities"
            referencedColumns: ["id", "hospital_id"]
          },
          {
            foreignKeyName: "referral_pathways_hospital_organization_fk"
            columns: ["hospital_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "hospitals"
            referencedColumns: ["id", "organization_id"]
          },
        ]
      }
      role_permissions: {
        Row: {
          created_at: string
          permission_id: number
          role_id: number
          scope: string
        }
        Insert: {
          created_at?: string
          permission_id: number
          role_id: number
          scope: string
        }
        Update: {
          created_at?: string
          permission_id?: number
          role_id?: number
          scope?: string
        }
        Relationships: [
          {
            foreignKeyName: "role_permissions_permission_scope_fk"
            columns: ["permission_id", "scope"]
            isOneToOne: false
            referencedRelation: "permissions"
            referencedColumns: ["id", "scope"]
          },
          {
            foreignKeyName: "role_permissions_role_scope_fk"
            columns: ["role_id", "scope"]
            isOneToOne: false
            referencedRelation: "roles"
            referencedColumns: ["id", "scope"]
          },
        ]
      }
      roles: {
        Row: {
          code: string
          created_at: string
          description: string | null
          display_name: string
          id: number
          is_system: boolean
          management_ref: string
          scope: string
        }
        Insert: {
          code: string
          created_at?: string
          description?: string | null
          display_name: string
          id?: never
          is_system?: boolean
          management_ref?: string
          scope: string
        }
        Update: {
          code?: string
          created_at?: string
          description?: string | null
          display_name?: string
          id?: never
          is_system?: boolean
          management_ref?: string
          scope?: string
        }
        Relationships: []
      }
      vital_sign_records: {
        Row: {
          capillary_glucose_mg_dl: number | null
          corrects_record_id: string | null
          created_at: string
          diastolic_bp_mm_hg: number | null
          episode_id: string
          glasgow_total: number | null
          heart_rate_bpm: number | null
          hospital_id: string
          id: string
          management_ref: string
          mean_arterial_pressure_mm_hg: number | null
          organization_id: string
          oxygen_saturation_percent: number | null
          pain_score: number | null
          patient_id: string
          recorded_at: string
          recorded_by: string | null
          respiratory_rate_rpm: number | null
          systolic_bp_mm_hg: number | null
          temperature_celsius: number | null
        }
        Insert: {
          capillary_glucose_mg_dl?: number | null
          corrects_record_id?: string | null
          created_at?: string
          diastolic_bp_mm_hg?: number | null
          episode_id: string
          glasgow_total?: number | null
          heart_rate_bpm?: number | null
          hospital_id: string
          id?: string
          management_ref?: string
          mean_arterial_pressure_mm_hg?: number | null
          organization_id: string
          oxygen_saturation_percent?: number | null
          pain_score?: number | null
          patient_id: string
          recorded_at: string
          recorded_by?: string | null
          respiratory_rate_rpm?: number | null
          systolic_bp_mm_hg?: number | null
          temperature_celsius?: number | null
        }
        Update: {
          capillary_glucose_mg_dl?: number | null
          corrects_record_id?: string | null
          created_at?: string
          diastolic_bp_mm_hg?: number | null
          episode_id?: string
          glasgow_total?: number | null
          heart_rate_bpm?: number | null
          hospital_id?: string
          id?: string
          management_ref?: string
          mean_arterial_pressure_mm_hg?: number | null
          organization_id?: string
          oxygen_saturation_percent?: number | null
          pain_score?: number | null
          patient_id?: string
          recorded_at?: string
          recorded_by?: string | null
          respiratory_rate_rpm?: number | null
          systolic_bp_mm_hg?: number | null
          temperature_celsius?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "vital_sign_records_corrects_record_patient_episode_hospital_fk"
            columns: [
              "corrects_record_id",
              "patient_id",
              "episode_id",
              "hospital_id",
            ]
            isOneToOne: false
            referencedRelation: "vital_sign_records"
            referencedColumns: ["id", "patient_id", "episode_id", "hospital_id"]
          },
          {
            foreignKeyName: "vital_sign_records_episode_patient_hospital_fk"
            columns: ["episode_id", "patient_id", "hospital_id"]
            isOneToOne: false
            referencedRelation: "care_episodes"
            referencedColumns: ["id", "patient_id", "hospital_id"]
          },
          {
            foreignKeyName: "vital_sign_records_hospital_organization_fk"
            columns: ["hospital_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "hospitals"
            referencedColumns: ["id", "organization_id"]
          },
          {
            foreignKeyName: "vital_sign_records_recorded_by_fkey"
            columns: ["recorded_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      change_hospital_membership_role: {
        Args: {
          requested_action: string
          target_hospital_id: string
          target_membership_ref: string
          target_role_ref: string
        }
        Returns: string
      }
      change_hospital_membership_status: {
        Args: {
          requested_status: string
          target_hospital_id: string
          target_management_ref: string
        }
        Returns: string
      }
      create_laboratory_result_with_components: {
        Args: {
          p_components: Json
          p_episode_id: string
          p_hospital_id: string
          p_order_id: string
          p_order_item_id: string
          p_organization_id: string
          p_patient_id: string
          p_resulted_at: string
          p_status: string
          p_supersedes_result_id: string
          p_supersession_reason: string
        }
        Returns: string
      }
      get_effective_hospital_capabilities: {
        Args: { target_hospital_id: string }
        Returns: {
          can_manage_bed_occupancy: boolean
          can_manage_care_episodes: boolean
          can_manage_clinical_notes: boolean
          can_manage_laboratory_exams: boolean
          can_manage_memberships: boolean
          can_manage_patients: boolean
          can_manage_referral_network: boolean
          can_manage_structure: boolean
          can_manage_vital_signs: boolean
          can_read_audit: boolean
          can_read_bed_occupancy: boolean
          can_read_care_episodes: boolean
          can_read_clinical_notes: boolean
          can_read_hospital: boolean
          can_read_laboratory_exams: boolean
          can_read_memberships: boolean
          can_read_patients: boolean
          can_read_referral_network: boolean
          can_read_structure: boolean
          can_read_vital_signs: boolean
          can_switch_context: boolean
        }[]
      }
      get_hospital_assignable_roles: {
        Args: { target_hospital_id: string }
        Returns: {
          role_label: string
          role_ref: string
        }[]
      }
      get_hospital_team: {
        Args: { target_hospital_id: string }
        Returns: {
          assigned_roles: Json
          can_reactivate: boolean
          can_suspend: boolean
          display_name: string
          management_ref: string
          membership_status: string
          role_labels: string[]
        }[]
      }
      transfer_episode_bed: {
        Args: { target_bed_id: string; target_episode_id: string }
        Returns: {
          assigned_by: string | null
          bed_id: string
          created_at: string
          ended_at: string | null
          ended_by: string | null
          episode_id: string
          hospital_id: string
          id: string
          management_ref: string
          organization_id: string
          started_at: string
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "bed_occupancies"
          isOneToOne: true
          isSetofReturn: false
        }
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const

