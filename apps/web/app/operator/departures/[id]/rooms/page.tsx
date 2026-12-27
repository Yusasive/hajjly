'use client';

import type { OperatorRoomsView, RoomKind } from '@hajjly/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { DepartureTabs } from '@/components/operator/ui';
import { errorText, Loading, PageHead, Panel, Tag } from '@/components/traveller/ui';
import { api } from '@/lib/api';
import { toast } from '@/lib/toast';

const KIND_LABELS: Record<RoomKind, string> = {
  WOMEN: 'Women',
  MEN: 'Men',
  COUPLE: 'Married couple',
};

export default function OperatorRoomsPage() {
  const { id } = useParams<{ id: string }>();
  const qc = useQueryClient();

  const [selectedBooking, setSelectedBooking] = useState<string | null>(null);
  const [roomName, setRoomName] = useState('');
  const [roomKind, setRoomKind] = useState<RoomKind>('WOMEN');
  const [roomFloor, setRoomFloor] = useState('');
  const [roomCap, setRoomCap] = useState(4);

  const query = useQuery({
    queryKey: ['operator', 'rooms', id],
    queryFn: () => api<OperatorRoomsView>(`/operator/cohorts/${id}/rooms`),
  });

  const assign = useMutation({
    mutationFn: ({ bookingId, roomId }: { bookingId: string; roomId: string | null }) =>
      api<OperatorRoomsView>(`/operator/cohorts/${id}/rooms/assign`, { method: 'POST', body: { bookingId, roomId } }),
    onSuccess: (updated) => {
      setSelectedBooking(null);
      qc.setQueryData(['operator', 'rooms', id], updated);
      void qc.invalidateQueries({ queryKey: ['operator', 'home'] });
    },
    onError: (e) => toast.error(errorText(e)),
  });

  const addRoom = useMutation({
    mutationFn: () =>
      api<OperatorRoomsView>(`/operator/cohorts/${id}/rooms`, {
        method: 'POST',
        body: { name: roomName, kind: roomKind, floor: roomFloor || undefined, capacity: Number(roomCap) || 2 },
      }),
    onSuccess: (updated) => {
      setRoomName('');
      setRoomFloor('');
      qc.setQueryData(['operator', 'rooms', id], updated);
    },
    onError: (e) => toast.error(errorText(e)),
  });

  if (query.isLoading) return <Loading />;
  if (!query.data) return <p className="tp-soft">Could not load rooms for this departure.</p>;

  const data = query.data;
  const picked = data.unassigned.find((u) => u.bookingId === selectedBooking) ?? data.unassigned[0] ?? null;

  return (
    <div className="tp-page">
      <PageHead title={data.cohortTitle}>
        Put travellers into hotel rooms and keep track of their guides.
      </PageHead>

      <DepartureTabs cohortId={id} />


      <Panel title={data.unassigned.length === 0 ? 'Everyone has a room' : `${data.unassigned.length} ${data.unassigned.length === 1 ? 'person needs' : 'people need'} a room`}>
        {data.unassigned.length === 0 ? (
          <p className="tp-soft">Every paid traveller in this departure has been placed in a room.</p>
        ) : (
          <div className="tp-options">
            {data.unassigned.map((u) => (
              <button
                key={u.bookingId}
                type="button"
                aria-pressed={picked?.bookingId === u.bookingId}
                onClick={() => setSelectedBooking(u.bookingId)}
              >
                <strong>{u.name}</strong>
                <span>{u.roomNote ?? 'No room requests'}</span>
              </button>
            ))}
          </div>
        )}
      </Panel>

      <Panel title="Rooms">
        {data.rooms.length === 0 ? (
          <p className="tp-soft">No rooms created yet. Add your hotel rooms below.</p>
        ) : (
          <div className="tp-rooms">
            {data.rooms.map((room) => {
              const full = room.occupants.length >= room.capacity;
              return (
                <div key={room.id} className="tp-room">
                  <div className="tp-row justify-between">
                    <strong>{room.name}</strong>
                    <Tag>{KIND_LABELS[room.kind]}</Tag>
                  </div>
                  <p className="tp-soft text-[15px]">
                    {room.floor ? `${room.floor} · ` : ''}
                    {room.occupants.length} of {room.capacity} beds used
                  </p>
                  <div className="flex flex-col gap-2">
                    {room.occupants.map((o) => (
                      <div key={o.bookingId} className="tp-row justify-between rounded-xl bg-[#fcfdfd] px-3 py-2">
                        <span>{o.name}</span>
                        <button
                          type="button"
                          className="tp-link text-[15px]"
                          disabled={assign.isPending}
                          onClick={() => assign.mutate({ bookingId: o.bookingId, roomId: null })}
                        >
                          Move out
                        </button>
                      </div>
                    ))}
                  </div>
                  {full ? (
                    <Tag>Full</Tag>
                  ) : picked ? (
                    <button
                      type="button"
                      className="tp-b tp-dark w-full"
                      disabled={assign.isPending}
                      onClick={() => assign.mutate({ bookingId: picked.bookingId, roomId: room.id })}
                    >
                      Put {picked.name.split(' ')[0]} here
                    </button>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}

        <div className="mt-2 rounded-2xl bg-[#eff4f5] p-5">
          <h3 className="mb-3">Add a room</h3>
          <div className="grid gap-3 sm:grid-cols-4">
            <input placeholder="Room name (e.g. Room 2)" value={roomName} onChange={(e) => setRoomName(e.target.value)} />
            <select value={roomKind} onChange={(e) => setRoomKind(e.target.value as RoomKind)}>
              <option value="WOMEN">Women</option>
              <option value="MEN">Men</option>
              <option value="COUPLE">Married couple</option>
            </select>
            <input placeholder="Floor (e.g. Ground floor)" value={roomFloor} onChange={(e) => setRoomFloor(e.target.value)} />
            <input type="number" min={1} max={12} value={roomCap} onChange={(e) => setRoomCap(Number(e.target.value))} />
          </div>
          <div className="mt-3">
            <button type="button" className="tp-b tp-dark" disabled={!roomName.trim() || addRoom.isPending} onClick={() => addRoom.mutate()}>
              {addRoom.isPending ? 'Adding…' : 'Add room'}
            </button>
          </div>
        </div>
      </Panel>

      <div className="tp-two">
        <Panel title="Guides">
          {data.guides.length === 0 ? (
            <p className="tp-soft">No guides listed yet. Ask Hajjly to add your guides to the departure trip info.</p>
          ) : (
            <div className="tp-list">
              {data.guides.map((g) => (
                <div key={g.name} className="tp-item">
                  <div>
                    <strong>{g.name}</strong>
                    <p className="tp-soft">{g.role}</p>
                  </div>
                  {g.phone && (
                    <a href={`tel:${g.phone}`} className="tp-link">
                      {g.phone}
                    </a>
                  )}
                </div>
              ))}
            </div>
          )}
        </Panel>

        <Panel title="What people asked for">
          {data.requests.length === 0 ? (
            <p className="tp-soft">No rooming preferences submitted yet.</p>
          ) : (
            <div className="tp-list">
              {data.requests.map((req) => (
                <div key={req.bookingId} className="tp-item">
                  <div>
                    <strong>{req.travellerName}</strong>
                    <p className="tp-soft">{req.text}</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Panel>
      </div>
    </div>
  );
}
